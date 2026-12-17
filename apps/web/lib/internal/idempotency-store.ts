// megaui:libs/email/internal/idempotency-store.ts@0ff3a9d
//
// Diff vs upstream (GC-03 / KUI-11, KUI-23):
// - Bound expiry and cleanup using PostgreSQL time and the configured retry window.
// - KUI-35 rechecks the retry window after acquiring the dispatch lock.
// - KUI-17 fences dispatch and preserves the first submission across owners.
// - PostgreSQL leases and fenced transitions replace process-local claims.
// - Derive delivery IDs with UUIDv5. Keep memory storage only for tests.

import { createHash, randomUUID } from "node:crypto";

import { getPool } from "@megaui/database";

type Terminal = "succeeded" | "failed";
type State = "in_progress" | "blocked_reconciliation" | Terminal;

type RecordSnapshot = {
  state: State;
  fingerprint: string;
  provider: string;
  owner: string | null;
  expired: boolean;
  submitted: string | null;
  resendExpired: boolean;
};

type Existing = { kind: "duplicate" | "awaiting" | "conflict" | "blocked" };
type Reservation = Existing | { kind: "claimed"; owner: string };

export function retryHorizonHours(value = process.env.INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS): number {
  if (value === undefined) return 72;
  const hours = Number(value);
  if (!/^[0-9]+$/.test(value) || hours <= 24 || hours > 2_147_483_647) {
    throw new Error("Invalid internal email retry horizon");
  }
  return hours;
}

export interface IdempotencyStore {
  sweep(): Promise<{ deleted: number; nowMicros: bigint }>;
  get(key: string): Promise<RecordSnapshot | undefined>;
  reserve(key: string, fingerprint: string, provider: string): Promise<Reservation>;
  markSubmitted(key: string, owner: string, fingerprint: string, provider: string, until?: bigint): Promise<boolean | "horizon">;
  block(key: string, row: RecordSnapshot, provider: string, currentOwner?: string): Promise<boolean>;
  finish(key: string, owner: string, state: Terminal, hours?: number): Promise<boolean>;
}

// Stable UUIDv5 namespace for internal email deliveries. Never rotate with deployment secrets.
const namespace = Buffer.from("74a72e4d310d46458429c493358bca3d", "hex");

export function deliveryIdFor(key: string): string {
  const bytes = createHash("sha1").update(namespace).update(key, "utf8").digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function replay(row: RecordSnapshot | undefined, fingerprint: string): Existing | undefined {
  if (!row) return;
  if (row.fingerprint !== fingerprint) return { kind: "conflict" };
  switch (row.state) {
    case "succeeded": return { kind: "duplicate" };
    case "blocked_reconciliation": return { kind: "blocked" };
    case "failed": return;
    case "in_progress": return row.expired ? undefined : { kind: "awaiting" };
    default: return { kind: "conflict" };
  }
}

export function needsReconciliation(row: RecordSnapshot, provider: string): boolean {
  return row.provider !== provider || row.resendExpired ||
    (provider === "smtp" && row.state === "in_progress" && row.submitted !== null);
}

// Preserve PostgreSQL microseconds across the compare-and-set round trip.
const snapshot = `SELECT state, request_fingerprint AS fingerprint, provider, owner_id AS owner,
    COALESCE(lease_expires_at <= now(), false) AS expired, to_char(first_submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted,
    provider = 'resend' AND first_submitted_at IS NOT NULL AND first_submitted_at <= now() - interval '23 hours' AS "resendExpired"
  FROM internal_email_idempotency WHERE idempotency_key = $1`;

export class PostgresIdempotencyStore implements IdempotencyStore {
  constructor(private readonly pool = getPool) {}

  async sweep() {
    const result = await this.pool().query<{ deleted: number; micros: string }>(
      `WITH batch AS (
         SELECT idempotency_key FROM internal_email_idempotency
         WHERE state IN ('succeeded', 'failed') AND expires_at IS NOT NULL AND expires_at <= now()
           AND (state='succeeded' OR (state='failed' AND first_submitted_at IS NULL))
         ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED
       ), removed AS (
         DELETE FROM internal_email_idempotency AS m USING batch
         WHERE m.idempotency_key=batch.idempotency_key RETURNING 1
       )
       SELECT count(*)::int AS deleted,
         (extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text AS micros FROM removed`,
    );
    const { deleted, micros } = result.rows[0]!;
    return { deleted, nowMicros: BigInt(micros) };
  }

  async get(key: string): Promise<RecordSnapshot | undefined> {
    return (await this.pool().query<RecordSnapshot>(snapshot, [key])).rows[0];
  }

  async reserve(key: string, fingerprint: string, provider: string): Promise<Reservation> {
    const owner = randomUUID();
    const inserted = await this.pool().query(
      `INSERT INTO internal_email_idempotency
        (idempotency_key, request_fingerprint, provider, owner_id, state, lease_expires_at, attempt_count)
       VALUES ($1, $2, $3, $4, 'in_progress', now() + interval '1 minute', 1)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [key, fingerprint, provider, owner],
    );
    if (inserted.rowCount === 1) return { kind: "claimed", owner };

    const row = await this.get(key);
    if (!row) return { kind: "awaiting" };
    const current = replay(row, fingerprint);
    if (current) return current;
    if (needsReconciliation(row, provider)) {
      if (await this.block(key, row, provider)) return { kind: "blocked" };
    } else {
      const claimed = await this.pool().query(
        `UPDATE internal_email_idempotency
         SET state='in_progress', owner_id=$4, lease_expires_at=now() + interval '1 minute',
             attempt_count=attempt_count+1
         WHERE idempotency_key=$1 AND request_fingerprint=$2 AND provider=$3
           AND state=$5 AND owner_id IS NOT DISTINCT FROM $6
           AND first_submitted_at IS NOT DISTINCT FROM $7::timestamptz
           AND (state='failed' OR (state='in_progress' AND lease_expires_at <= now()))
           AND (provider<>'resend' OR first_submitted_at IS NULL OR first_submitted_at > now() - interval '23 hours')
           AND (provider<>'smtp' OR state='failed' OR first_submitted_at IS NULL)`,
        [key, fingerprint, provider, owner, row.state, row.owner, row.submitted],
      );
      if (claimed.rowCount === 1) return { kind: "claimed", owner };
    }
    // A lost race only reads the winner. Never dispatch from stale state.
    return replay(await this.get(key), fingerprint) ?? { kind: "awaiting" };
  }

  async block(key: string, row: RecordSnapshot, provider: string, currentOwner?: string) {
    const result = await this.pool().query(
      `UPDATE internal_email_idempotency
       SET state='blocked_reconciliation', expires_at=NULL, lease_expires_at=NULL
       WHERE idempotency_key=$1 AND request_fingerprint=$2 AND provider=$3
         AND state=$4 AND owner_id IS NOT DISTINCT FROM $5
         AND first_submitted_at IS NOT DISTINCT FROM $6::timestamptz
         AND (
           ((state='failed' OR (state='in_progress' AND lease_expires_at <= clock_timestamp()))
             AND (provider<>$7
               OR (provider='resend' AND first_submitted_at <= clock_timestamp() - interval '23 hours')
               OR (provider='smtp' AND state='in_progress' AND first_submitted_at IS NOT NULL)))
           OR (state='in_progress' AND owner_id=$8 AND provider=$7 AND first_submitted_at IS NOT NULL
             AND lease_expires_at > clock_timestamp()
             AND (provider='smtp' OR (provider='resend' AND first_submitted_at <= clock_timestamp() - interval '23 hours')))
         )`,
      [key, row.fingerprint, row.provider, row.state, row.owner, row.submitted, provider, currentOwner ?? null],
    );
    return result.rowCount === 1;
  }

  async markSubmitted(key: string, owner: string, fingerprint: string, provider: string, until?: bigint) {
    // Sample after any lock wait, once for the lease, the caller and the provider.
    const result = await this.pool().query<{ expired: boolean; marked: boolean }>(
      `WITH locked AS MATERIALIZED (
         SELECT idempotency_key FROM internal_email_idempotency
         WHERE idempotency_key=$1 AND owner_id=$2 AND state='in_progress'
           AND request_fingerprint=$3 AND provider=$4 FOR UPDATE
       ), checked AS MATERIALIZED (
         SELECT idempotency_key, clock_timestamp() AS stamp FROM locked
       ), marked AS (
         UPDATE internal_email_idempotency AS m
         SET first_submitted_at=COALESCE(m.first_submitted_at, c.stamp)
         FROM checked AS c WHERE m.idempotency_key=c.idempotency_key
           AND m.owner_id=$2 AND m.state='in_progress' AND m.lease_expires_at > c.stamp
           AND m.request_fingerprint=$3 AND m.provider=$4
           AND ($5::numeric IS NULL OR extract(epoch FROM c.stamp) * 1000000 < $5)
           AND (m.provider<>'resend' OR m.first_submitted_at IS NULL
                OR m.first_submitted_at > c.stamp - interval '23 hours')
         RETURNING 1
       )
       SELECT extract(epoch FROM stamp) * 1000000 >= $5::numeric AS expired,
              EXISTS(SELECT FROM marked) AS marked FROM checked`,
      [key, owner, fingerprint, provider, until?.toString() ?? null],
    );
    const row = result.rows[0];
    return row?.expired ? "horizon" as const : row?.marked === true;
  }

  async finish(key: string, owner: string, state: Terminal, hours = retryHorizonHours()): Promise<boolean> {
    const result = await this.pool().query(
      `UPDATE internal_email_idempotency SET state=$3, lease_expires_at=NULL,
         expires_at=CASE WHEN $3='succeeded' OR first_submitted_at IS NULL THEN
           GREATEST(expires_at,
             COALESCE(first_submitted_at, created_at) + make_interval(hours => GREATEST(168, $4::int), mins => 5),
             clock_timestamp() + make_interval(hours => $4::int, mins => 5))
         ELSE NULL END
       WHERE idempotency_key=$1 AND owner_id=$2 AND state='in_progress'
         AND ($3<>'failed' OR provider<>'smtp' OR first_submitted_at IS NULL
              OR lease_expires_at > clock_timestamp())`,
      [key, owner, state, hours],
    );
    return result.rowCount === 1;
  }
}

export const defaultIdempotencyStore = new PostgresIdempotencyStore();

/** Isolated test double. No production fallback. */
export class MemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, RecordSnapshot>();

  async sweep() {
    return { deleted: 0, nowMicros: BigInt(Date.now()) * 1000n };
  }

  clear(): void {
    this.records.clear();
  }

  async get(key: string) {
    return this.records.get(key);
  }

  async reserve(key: string, fingerprint: string, provider: string): Promise<Reservation> {
    const row = this.records.get(key);
    const current = replay(row, fingerprint);
    if (current) return current;
    if (row && needsReconciliation(row, provider)) {
      row.state = "blocked_reconciliation";
      return { kind: "blocked" };
    }
    const owner = randomUUID();
    this.records.set(key, {
      fingerprint, provider, owner, state: "in_progress", expired: false,
      submitted: row?.submitted ?? null, resendExpired: false,
    });
    return { kind: "claimed", owner };
  }

  async block(key: string, expected: RecordSnapshot, provider: string, currentOwner?: string) {
    const row = this.records.get(key);
    if (!row || row.owner !== expected.owner || row.fingerprint !== expected.fingerprint ||
        row.provider !== expected.provider || row.state !== expected.state || row.submitted !== expected.submitted) return false;
    if (row.state === "in_progress" && !row.expired) {
      if (row.owner !== currentOwner || !row.submitted || (provider !== "smtp" && !row.resendExpired)) return false;
    } else if (replay(row, row.fingerprint) || !needsReconciliation(row, provider)) return false;
    row.state = "blocked_reconciliation";
    return true;
  }

  async markSubmitted(key: string, owner: string, fingerprint: string, provider: string) {
    const row = this.records.get(key);
    if (!row || row.state !== "in_progress" || row.expired || row.owner !== owner ||
        row.fingerprint !== fingerprint || row.provider !== provider || row.resendExpired) return false;
    row.submitted ??= new Date().toISOString();
    return true;
  }

  async finish(key: string, owner: string, state: Terminal) {
    const row = this.records.get(key);
    if (row?.owner !== owner || row.state !== "in_progress") return false;
    row.state = state;
    return true;
  }
}


export function fingerprintInternalEmailBody(body: {
  event_type: string;
  recipient: { username: string; email: string };
  locale: string;
  payload: Record<string, unknown>;
}): string {
  const canonical = JSON.stringify({
    event_type: body.event_type,
    recipient: {
      username: body.recipient.username,
      email: body.recipient.email,
    },
    locale: body.locale,
    payload: body.payload,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
