import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { checkRuntimeRoleScope, createDatabaseClient, type DatabaseClient } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import { POST } from "@/app/api/internal/notifications/email/route";
import {
  setInternalEmailIdempotencyStoreForTests, setInternalEmailSenderForTests, type ProductEmailSendArgs,
} from "@/lib/internal/notifications-email";
import {
  deliveryIdFor, fingerprintInternalEmailBody, PostgresIdempotencyStore,
} from "@/lib/internal/idempotency-store";

const key = "fixture-1";
const payload = {
  event_type: "issue.comment.created",
  recipient: { username: "tester", email: "tester@example.com" },
  locale: "en",
  payload: {
    actorUsername: "alice", issueLink: "https://example.com/issues/1",
    issueTitle: "Bug", commentExcerpt: "Looks good",
  },
};
const fingerprint = fingerprintInternalEmailBody(payload);
const deliveryId = deliveryIdFor(key);
const bearer = randomBytes(32).toString("hex");

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function post(changed = false, attempted?: string) {
  return POST(new Request("http://localhost/api/internal/notifications/email", {
    method: "POST",
    headers: {
      authorization: `Bearer ${bearer}`, "idempotency-key": key,
      ...(attempted === undefined ? {} : { "X-First-Attempt-At": attempted }),
    },
    body: JSON.stringify(changed ? { ...payload, locale: "zh" } : payload),
  }));
}

describe("Postgres internal email coordination", () => {
  let instance: IsolatedPostgres;
  let admin: DatabaseClient;
  let first: DatabaseClient;
  let second: DatabaseClient;
  let runtimeUrl: string;
  let a: PostgresIdempotencyStore;
  let b: PostgresIdempotencyStore;
  const send = vi.fn(async (args: ProductEmailSendArgs) => {
    expect(args.deliveryId).toBe(deliveryId);
    return { ok: true as const };
  });

  beforeAll(async () => {
    instance = await createIsolatedPostgres();
    await instance.migrate();
    admin = createDatabaseClient({ connectionString: instance.databaseUrl });
    const url = new URL(instance.databaseUrl);
    url.username = "mail_runtime";
    url.password = randomBytes(16).toString("hex");
    await admin.pool.query(`
      CREATE ROLE mail_runtime LOGIN PASSWORD '${url.password}';
      GRANT USAGE ON SCHEMA public TO mail_runtime;
      GRANT SELECT, INSERT, UPDATE, DELETE ON internal_email_idempotency TO mail_runtime
    `);
    runtimeUrl = url.href;
    first = createDatabaseClient({ connectionString: runtimeUrl });
    second = createDatabaseClient({ connectionString: runtimeUrl });
    for (const replica of [first, second]) {
      expect(await checkRuntimeRoleScope(replica.pool, { nodeEnv: "production" })).toEqual([]);
    }
    a = new PostgresIdempotencyStore(() => first.pool);
    b = new PostgresIdempotencyStore(() => second.pool);
  }, 120_000);

  afterAll(async () => {
    try {
      await Promise.all([first?.close(), second?.close(), admin?.close()]);
    } finally {
      await instance?.destroy();
    }
  }, 120_000);

  beforeEach(async () => {
    vi.stubEnv("INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS", undefined);
    vi.stubEnv("AUTH_MODE", "legacy");
    vi.stubEnv("AUTH_PROVIDER", undefined);
    vi.stubEnv("MEGA2_INTERNAL_MAIL_BEARER", bearer);
    setInternalEmailIdempotencyStoreForTests(a);
    setInternalEmailSenderForTests(send);
    send.mockClear();
    await admin.pool.query("DELETE FROM internal_email_idempotency");
  });

  afterEach(() => {
    setInternalEmailIdempotencyStoreForTests(null);
    setInternalEmailSenderForTests(null);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  async function read() {
    const result = await admin.pool.query(
      `SELECT *, lease_expires_at > now() AS active, first_submitted_at::text AS submitted
       FROM internal_email_idempotency WHERE idempotency_key=$1`, [key],
    );
    expect(result.rowCount).toBe(1);
    return result.rows[0];
  }

  async function expire() {
    await admin.pool.query("UPDATE internal_email_idempotency SET lease_expires_at=now() - interval '1 minute'");
  }

  async function assertError(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
  }

  async function restart() {
    const script = `
      import { handleInternalNotificationEmail, setInternalEmailSenderForTests } from "./lib/internal/notifications-email.ts";
      import { closeDatabaseClient } from "@megaui/database";
      let calls = 0;
      setInternalEmailSenderForTests(async () => { calls++; return { ok: true }; });
      try {
        const response = await handleInternalNotificationEmail(new Request("http://localhost/api/internal/notifications/email", {
          method: "POST", headers: {
            authorization: "Bearer " + process.env.MEGA2_INTERNAL_MAIL_BEARER, "idempotency-key": "fixture-1",
          }, body: process.env.TEST_MAIL_BODY,
        }));
        process.stdout.write(JSON.stringify({ status: response.status, body: await response.json(), calls }));
      } finally { await closeDatabaseClient(); }
    `;
    const result = await promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      env: { NODE_ENV: "test", PATH: process.env.PATH, DATABASE_URL: runtimeUrl, AUTH_MODE: "legacy",
        TEST_MAIL_BODY: JSON.stringify(payload), MEGA2_INTERNAL_MAIL_BEARER: bearer },
      timeout: 20_000,
    });
    return JSON.parse(result.stdout);
  }

  it("replays after process restart and across replicas using the same delivery ID", async () => {
    const accepted = { accepted: true, delivery_id: deliveryId };
    expect(await restart()).toEqual({ status: 202, body: { ...accepted, duplicate: false }, calls: 1 });
    expect(await restart()).toEqual({ status: 202, body: { ...accepted, duplicate: true }, calls: 0 });
    for (const replica of [a, b]) {
      setInternalEmailIdempotencyStoreForTests(replica);
      const response = await post();
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ ...accepted, duplicate: true });
    }
    await assertError(await post(true), 409, "idempotency_conflict");
    expect(send).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ state: "succeeded", attempt_count: 1 });
  }, 60_000);

  it("claims once, returns 425 while active and fences a late producer after takeover", async () => {
    const started = signal();
    const resume = signal();
    send.mockImplementationOnce(async () => {
      started.resolve();
      await resume.promise;
      return { ok: true };
    });
    const old = post();
    try {
      await started.promise;
      const row = await read();
      expect(row.submitted).toEqual(expect.any(String));
      expect(row).toMatchObject({
        idempotency_key: key, request_fingerprint: fingerprint, provider: "test",
        state: "in_progress", attempt_count: 1, owner_id: expect.any(String), active: true,
      });
      setInternalEmailIdempotencyStoreForTests(b);
      await assertError(await post(), 425, "idempotency_in_progress");
      await assertError(await post(true), 409, "idempotency_conflict");
      await expire();
      await assertError(await post(true), 409, "idempotency_conflict");
      expect(send).toHaveBeenCalledTimes(1);
      const winner = await post();
      expect(winner.status).toBe(202);
      expect(await winner.json()).toEqual({ delivery_id: deliveryId, accepted: true, duplicate: false });
      expect((await read()).owner_id).not.toBe(row.owner_id);
      expect(await a.finish(key, row.owner_id, "failed")).toBe(false);
    } finally {
      resume.resolve();
    }
    expect(await (await old).json()).toMatchObject({ delivery_id: deliveryId, duplicate: true });
    expect(await read()).toMatchObject({ state: "succeeded", attempt_count: 2 });
    expect(send.mock.calls.map(([args]) => args.deliveryId)).toEqual([deliveryId, deliveryId]);
  });

  it("chooses one owner for competing inserts and expired reservations", async () => {
    for (const attempt of [1, 2]) {
      const results = await Promise.all([a, b, a, b].map(store => store.reserve(key, fingerprint, "test")));
      expect(results.filter(r => r.kind === "claimed")).toHaveLength(1);
      expect(results.filter(r => r.kind === "awaiting")).toHaveLength(3);
      expect((await read()).attempt_count).toBe(attempt);
      await expire();
    }
  });

  it.each(["failed", "expired"])("blocks a provider switch on %s and never resends", async state => {
    const claim = await a.reserve(key, fingerprint, "smtp");
    if (claim.kind !== "claimed") throw new Error("expected a fresh owner");
    if (state === "failed") await a.finish(key, claim.owner, "failed");
    else await expire();
    await assertError(await post(true), 409, "idempotency_conflict");
    await assertError(await post(), 409, "blocked_reconciliation");
    setInternalEmailSenderForTests(send, "smtp");
    await assertError(await post(), 409, "blocked_reconciliation");
    await assertError(await post(true), 409, "idempotency_conflict");
    expect(await a.finish(key, claim.owner, "succeeded")).toBe(false);
    expect(await read()).toMatchObject({ state: "blocked_reconciliation", attempt_count: 1, expires_at: null });
    expect(send).not.toHaveBeenCalled();
  });

  it("preserves the first submission and increments attempts on failed retries", async () => {
    const claim = await a.reserve(key, fingerprint, "resend");
    if (claim.kind !== "claimed") throw new Error("expected a fresh owner");
    await admin.pool.query("UPDATE internal_email_idempotency SET first_submitted_at=now()");
    const before = await read();
    expect((await a.get(key))?.submitted).toMatch(/T.*\.\d{6}Z$/);
    expect(await a.finish(key, claim.owner, "failed")).toBe(true);
    setInternalEmailSenderForTests(send, "resend");
    expect((await post()).status).toBe(202);
    expect(await read()).toMatchObject({ submitted: before.submitted, attempt_count: 2, state: "succeeded" });
  });

  it("rereads a concurrent success instead of overwriting it on provider change", async () => {
    const claim = await a.reserve(key, fingerprint, "smtp");
    if (claim.kind !== "claimed") throw new Error("expected a fresh owner");
    await expire();
    const snapshot = await a.get(key);
    vi.spyOn(b, "get").mockImplementationOnce(async () => {
      expect(await a.finish(key, claim.owner, "succeeded")).toBe(true);
      return snapshot;
    });
    expect(await b.reserve(key, fingerprint, "test")).toEqual({ kind: "duplicate" });
    expect(await read()).toMatchObject({ state: "succeeded", attempt_count: 1 });
  });

  it("fails closed when the store cannot read", async () => {
    vi.spyOn(a, "get").mockRejectedValueOnce(new Error("private diagnostic"));
    const response = await post();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "upstream_unavailable", message: "email delivery failed" });
    expect(send).not.toHaveBeenCalled();
  });

  async function stamp(minutes: number): Promise<string> {
    const { rows } = await admin.pool.query(
      "SELECT now() + make_interval(mins => $1::int) AS stamp", [minutes],
    );
    return rows[0].stamp.toISOString();
  }

  it.each(["", "wrong", "2026-02-29T00:00:00Z", "2024-01-01T24:00:00Z",
    "2026-12-17T12:00:00+00:00", "2026-12-17T12:00:00", "2026-12-17 12:00:00Z",
  ])("rejects malformed or non-Z time %s without delivery", async header => {
    await assertError(await post(false, header), 400, "invalid_first_attempt_at");
    expect(send).not.toHaveBeenCalled();
    expect(await a.get(key)).toBeUndefined();
  });

  it("refuses excessive positive skew", async () => {
    await assertError(await post(false, await stamp(6)), 400, "invalid_first_attempt_at");
    expect(send).not.toHaveBeenCalled();
    expect(await a.get(key)).toBeUndefined();
  });

  it("refuses an expired chain without a row, using database time", async () => {
    vi.spyOn(Date, "now").mockReturnValue(0);
    await assertError(await post(false, await stamp(-72 * 60)), 422, "retry_horizon_expired");
    expect(send).not.toHaveBeenCalled();
    expect(await a.get(key)).toBeUndefined();
  });

  it.each([168, 240])("keeps the full five-minute margin for %i hours", async hours => {
    vi.stubEnv("INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS", String(hours));
    const header = await stamp(5);
    expect((await post(false, header)).status).toBe(202);
    expect(send).toHaveBeenCalledTimes(1);
    send.mockClear();
    const initial = await read();
    const ttl = hours * 60 + 5;
    expect(initial.expires_at.getTime()).toBeGreaterThanOrEqual(initial.created_at.getTime() + ttl * 60_000);
    // Advance the whole chain relative to the real database clock, never refresh its header.
    let previous = 0;
    for (const elapsed of [ttl - 4, ttl - 1, ttl + 1]) {
      await admin.pool.query(
        `UPDATE internal_email_idempotency
         SET created_at=created_at-make_interval(mins=>$1::int),
             first_submitted_at=first_submitted_at-make_interval(mins=>$1::int),
             expires_at=expires_at-make_interval(mins=>$1::int)`, [elapsed - previous],
      );
      previous = elapsed;
      const shifted = new Date(Date.parse(header) - elapsed * 60_000).toISOString();
      const response = await post(false, shifted);
      if (elapsed < ttl) {
        expect(response.status).toBe(202);
        expect(await response.json()).toMatchObject({ duplicate: true });
        expect((await read()).state).toBe("succeeded");
      } else {
        await assertError(response, 422, "retry_horizon_expired");
        expect(await a.get(key)).toBeUndefined();
      }
      expect(send).not.toHaveBeenCalled();
    }
    expect((await post()).status).toBe(202);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("retains a pre-dispatch failure for seven days and bounds each sweep", async () => {
    const claim = await a.reserve(key, fingerprint, "test");
    if (claim.kind !== "claimed") throw new Error("expected a claim");
    expect(await a.finish(key, claim.owner, "failed")).toBe(true);
    const failure = await read();
    expect(failure.first_submitted_at).toBeNull();
    expect(failure.expires_at.getTime() - failure.created_at.getTime()).toBe(10_085 * 60_000);
    expect((await b.sweep()).deleted).toBe(0);
    await admin.pool.query(`
      UPDATE internal_email_idempotency SET expires_at=now()-interval '1 minute';
      INSERT INTO internal_email_idempotency
        (idempotency_key, state, request_fingerprint, provider, attempt_count, expires_at)
      SELECT n::text, 'succeeded', 'fixture', 'test', 1, now() FROM generate_series(1, 33) AS n`);
    expect((await a.sweep()).deleted).toBe(32);
    expect(await b.get(key)).toBeUndefined();
    expect((await b.sweep()).deleted).toBe(2);
  });

  it.each(["blocked_reconciliation", "failed", "in_progress"])("never sweeps %s after submission", async state => {
    const claim = await a.reserve(key, fingerprint, "resend");
    if (claim.kind !== "claimed") throw new Error("expected a claim");
    await admin.pool.query(
      `UPDATE internal_email_idempotency SET first_submitted_at=now()-interval '200 hours',
        expires_at=now()-interval '1 hour'`,
    );
    if (state === "failed") {
      expect(await a.finish(key, claim.owner, "failed")).toBe(true);
      expect((await read()).expires_at).toBeNull();
    }
    // Even a stale expiry imported with an unsafe state must not qualify.
    await admin.pool.query(
      "UPDATE internal_email_idempotency SET state=$1, expires_at=now()-interval '1 hour'", [state],
    );
    expect((await b.sweep()).deleted).toBe(0);
    expect((await read()).state).toBe(state);
  });

  it("honors the terminal time and preserves any longer existing expiry", async () => {
    for (const [name, extension] of [["late", 0], ["extended", 300]] as const) {
      const claim = await a.reserve(name, fingerprint, "test");
      if (claim.kind !== "claimed") throw new Error("expected a claim");
      const row = await admin.pool.query(
        `UPDATE internal_email_idempotency SET created_at=now()-interval '6 days',
           first_submitted_at=now()-interval '5 days', expires_at=now()+make_interval(hours=>$2::int)
         WHERE idempotency_key=$1 RETURNING expires_at, now()+interval '72 hours 5 minutes' AS minimum`,
        [name, extension],
      );
      expect(await a.finish(name, claim.owner, "succeeded")).toBe(true);
      const { rows } = await admin.pool.query(
        "SELECT expires_at FROM internal_email_idempotency WHERE idempotency_key=$1", [name],
      );
      expect(rows[0].expires_at.getTime()).toBeGreaterThanOrEqual(row.rows[0].minimum.getTime());
      expect(rows[0].expires_at.getTime()).toBeGreaterThanOrEqual(row.rows[0].expires_at.getTime());
    }
  });

  it("extends retained records during a paused window change", async () => {
    expect((await post()).status).toBe(202);
    const before = await read();
    expect((await a.sweep()).deleted).toBe(0);
    await admin.pool.query(`UPDATE internal_email_idempotency
      SET expires_at=GREATEST(expires_at, now()+interval '240 hours 5 minutes')
      WHERE state='succeeded' OR (state='failed' AND first_submitted_at IS NULL)`);
    vi.stubEnv("INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS", "240");
    expect((await read()).expires_at.getTime()).toBeGreaterThan(before.expires_at.getTime());
    await admin.pool.query("UPDATE internal_email_idempotency SET expires_at=expires_at-interval '200 hours'");
    send.mockClear();
    expect(await (await post(false, await stamp(-200 * 60))).json()).toMatchObject({ duplicate: true });
    expect(send).not.toHaveBeenCalled();
  });

  it("persists first dispatch before I/O and rejects a late owner during takeover", async () => {
    const firstClaim = await a.reserve(key, fingerprint, "resend");
    if (firstClaim.kind !== "claimed") throw new Error("expected initial claim");
    expect((await read()).submitted).toBeNull();
    expect(await a.markSubmitted(key, firstClaim.owner, "other", "resend")).toBe(false);
    expect(await a.markSubmitted(key, firstClaim.owner, fingerprint, "smtp")).toBe(false);
    expect((await read()).submitted).toBeNull();
    expect(await a.markSubmitted(key, firstClaim.owner, fingerprint, "resend")).toBe(true);
    const submitted = (await read()).submitted;
    expect(submitted).toEqual(expect.any(String));
    await expire();
    expect(await a.markSubmitted(key, firstClaim.owner, fingerprint, "resend")).toBe(false);
    const rivals = await Promise.all([a, b].map(store => store.reserve(key, fingerprint, "resend")));
    expect(rivals.filter(r => r.kind === "awaiting")).toHaveLength(1);
    const winner = rivals.find(r => r.kind === "claimed");
    if (!winner || winner.kind !== "claimed") throw new Error("expected takeover");
    expect(winner.owner).not.toBe(firstClaim.owner);
    expect(await b.markSubmitted(key, winner.owner, fingerprint, "resend")).toBe(true);
    expect(await a.markSubmitted(key, firstClaim.owner, fingerprint, "resend")).toBe(false);
    for (const state of ["succeeded", "failed"] as const) {
      expect(await a.finish(key, firstClaim.owner, state)).toBe(false);
      expect(await read()).toMatchObject({
        state: "in_progress", active: true, attempt_count: 2, submitted, owner_id: winner.owner,
      });
    }
    expect(await b.finish(key, winner.owner, "succeeded")).toBe(true);
    expect(await read()).toMatchObject({ submitted, state: "succeeded" });
  });

  it("never submits when a different owner has taken the claim before dispatch", async () => {
    const mark = a.markSubmitted.bind(a);
    vi.spyOn(a, "markSubmitted").mockImplementationOnce(async (...args) => {
      await expire();
      expect((await b.reserve(key, fingerprint, "test")).kind).toBe("claimed");
      return mark(...args);
    });
    await assertError(await post(), 425, "idempotency_in_progress");
    expect(send).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ submitted: null, state: "in_progress", attempt_count: 2 });
  });
});
