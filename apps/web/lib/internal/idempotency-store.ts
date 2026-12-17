// megaui:libs/email/internal/idempotency-store.ts@0ff3a9d
//
// Diff vs upstream (GC-03 / KUI-11, KUI-23):
// - Bound expiry and cleanup using PostgreSQL time and the configured retry window.
// - KUI-36 scans a bounded primary-key range without loading a sender.
// - KUI-35 rechecks the retry window after acquiring the dispatch lock.
// - KUI-17 fences dispatch and preserves the first submission across owners.
// - PostgreSQL leases and fenced transitions replace process-local claims.
// - Derive delivery IDs with UUIDv5. Keep memory storage only for tests.

import { createHash, randomUUID } from "node:crypto";

import { createDatabaseClient, getPool } from "@megaui/database";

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

type Round = { high: string; cursor: string; started: string };
type Page = { high: string | null; last: string | null; started: string; scanned: number; blocked: number; done: boolean };

// Keep both index bounds independent of eligibility. A hot tail must not
// postpone revisiting keys that expired behind the cursor.
export function reconciliationQuery(round?: Round) {
  const upper = round
    ? "SELECT $1::text AS high, $2::text AS started"
    : `SELECT (SELECT idempotency_key FROM internal_email_idempotency
               ORDER BY idempotency_key DESC LIMIT 1) AS high,
              to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS started`;
  return {
    text: `WITH bounds AS MATERIALIZED (${upper}),
      page AS MATERIALIZED (
        SELECT idempotency_key, request_fingerprint, state, owner_id, first_submitted_at, provider
        FROM internal_email_idempotency
        WHERE idempotency_key <= (SELECT high FROM bounds)
          ${round ? "AND idempotency_key > $3" : ""}
        ORDER BY idempotency_key LIMIT 128
      ), changed AS (
        UPDATE internal_email_idempotency AS m
        SET state='blocked_reconciliation', expires_at=NULL, lease_expires_at=NULL
        FROM page AS p WHERE m.idempotency_key=p.idempotency_key
          AND m.idempotency_key = ANY(ARRAY(SELECT idempotency_key FROM page))
          AND m.request_fingerprint=p.request_fingerprint AND m.provider=p.provider
          AND m.owner_id IS NOT DISTINCT FROM p.owner_id AND m.state=p.state
          AND m.first_submitted_at IS NOT DISTINCT FROM p.first_submitted_at
          AND m.first_submitted_at IS NOT NULL
          AND (m.state='failed' OR (m.state='in_progress' AND m.lease_expires_at <= clock_timestamp()))
          AND ((m.provider='resend' AND m.first_submitted_at <= clock_timestamp() - interval '23 hours')
            OR (m.provider='smtp' AND m.state='in_progress'))
        RETURNING 1
      ), progress AS (
        SELECT count(*)::int AS scanned, max(idempotency_key) AS last FROM page
      )
      SELECT high, started, scanned, last, scanned < 128 OR last = high AS done,
        (SELECT count(*)::int FROM changed) AS blocked FROM bounds, progress`,
    values: round ? [round.high, round.started, round.cursor] : [],
  };
}

async function reconcilePage(connectionString: string, round?: Round): Promise<Page> {
  // A cold connection and the statement share one budget. Never let a
  // timed-out query survive into a later page or the application's pool.
  const deadline = performance.now() + 1_000;
  const disconnected = () => console.warn("internal email: reconciliation connection closed");
  const client = createDatabaseClient({
    connectionString, max: 1,
    connectionTimeoutMillis: 1_000, statementTimeoutMillis: 1_000, onPoolError: disconnected,
  });
  try {
    const conn = await client.pool.connect();
    conn.on("error", disconnected);
    try {
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) throw new Error("Reconciliation connection deadline");
      const query = { ...reconciliationQuery(round), query_timeout: remaining };
      return (await conn.query<Page>(query)).rows[0]!;
    } finally {
      conn.release(true);
    }
  } finally {
    await client.close();
  }
}

type Rotation = { close(): Promise<void> };
const runtime = globalThis as typeof globalThis & { megauiEmailRotation?: Rotation };

export async function stopEmailReconciliation(): Promise<void> {
  await runtime.megauiEmailRotation?.close();
}

export function startEmailReconciliation(scan?: (round?: Round) => Promise<Page>): Rotation {
  if (runtime.megauiEmailRotation) return runtime.megauiEmailRotation;
  const connectionString = process.env.DATABASE_URL;
  const run = scan ?? ((page?: Round) => reconcilePage(connectionString ?? "", page));
  let round: Round | undefined;
  let pages = 0;
  let since = performance.now();
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  let pending: Promise<void>;

  async function tick() {
    if (!round) {
      pages = 0;
      since = performance.now();
    }
    try {
      const page = await run(round);
      round = page.done || page.high === null || page.last === null
        ? undefined : { high: page.high, started: page.started, cursor: page.last };
      console.info("internal email reconciliation", {
        started: page.started, pages: ++pages, elapsedMs: Math.round(performance.now() - since),
        blocked: page.blocked, complete: !round,
      });
    } catch {
      console.warn("internal email: reconciliation unavailable, retrying next minute");
    } finally {
      if (!closed) {
        timer = setTimeout(() => {
          // A new database must start its own round during registration.
          if (connectionString !== process.env.DATABASE_URL) {
            void rotation.close();
            return;
          }
          pending = tick();
        }, 60_000);
        timer.unref();
      }
    }
  }

  const rotation = {
    async close() {
      closed = true;
      clearTimeout(timer);
      await pending;
      if (runtime.megauiEmailRotation === rotation) delete runtime.megauiEmailRotation;
    },
  };
  runtime.megauiEmailRotation = rotation;
  pending = tick();
  return rotation;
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
