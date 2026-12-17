import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { checkRuntimeRoleScope, createDatabaseClient, type DatabaseClient } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import * as mail from "@megaui/email";
import * as settings from "@/lib/mail-settings";
import { POST } from "@/app/api/internal/notifications/email/route";
import {
  setInternalEmailIdempotencyStoreForTests, setInternalEmailSenderForTests, type ProductEmailSendArgs,
} from "@/lib/internal/notifications-email";
import {
  deliveryIdFor, fingerprintInternalEmailBody, PostgresIdempotencyStore, reconciliationQuery, startEmailReconciliation,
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
      CREATE SCHEMA fixture;
      CREATE FUNCTION fixture.clock_timestamp() RETURNS timestamptz LANGUAGE sql STABLE AS 'SELECT now()';
      CREATE ROLE mail_runtime LOGIN PASSWORD '${url.password}';
      GRANT USAGE ON SCHEMA fixture, public TO mail_runtime;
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

  function productionMail() {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("EMAIL_DEFAULT_FROM", "notify@example.com");
    vi.stubEnv("RESEND_API_KEY", randomBytes(32).toString("hex"));
    vi.stubEnv("SMTP_HOST", "localhost");
    vi.stubEnv("SMTP_PORT", "587");
    vi.stubEnv("SMTP_USER", undefined);
    vi.stubEnv("SMTP_PASS", undefined);
    setInternalEmailSenderForTests(null);
    vi.spyOn(settings, "readMailOverride").mockResolvedValue(null);
    const resend = vi.fn<mail.ResendClientLike["emails"]["send"]>(async () => ({
      data: { id: "accepted" }, error: null,
    }));
    const smtp = vi.fn<mail.SmtpTransport["sendMail"]>(async () => ({ messageId: "accepted" }));
    vi.spyOn(mail, "createEmailSender").mockImplementation(config => {
      const provider = config.provider;
      if (provider.kind === "resend") {
        return new mail.EmailSender({ ...config, provider: { ...provider, client: { emails: { send: resend } } } });
      }
      if (provider.kind === "smtp") {
        return new mail.EmailSender({ ...config, provider: { ...provider, transport: { sendMail: smtp } } });
      }
      throw new Error("unexpected provider");
    });
    return { resend, smtp };
  }

  async function submitAndLoseReply(resend: ReturnType<typeof productionMail>["resend"], state: string) {
    const accepted: string[] = [];
    resend.mockImplementationOnce(async (_, options) => {
      accepted.push(options?.idempotencyKey ?? "");
      throw new Error("timeout after acceptance");
    });
    await assertError(await post(), 503, "upstream_unavailable");
    expect(accepted).toEqual([key]);
    expect(await read()).toMatchObject({ state: "failed", submitted: expect.any(String), expires_at: null });
    if (state === "expired") {
      await admin.pool.query(`UPDATE internal_email_idempotency
        SET state='in_progress', lease_expires_at=now()-interval '1 minute'`);
    }
    resend.mockClear();
  }

  // A private test schema freezes the dispatch clock at PostgreSQL transaction time.
  // Production queries are unchanged. The actual two-connection race below uses wall time.
  async function withFrozenClock(delta: number, exercise: (store: PostgresIdempotencyStore) => Promise<void>) {
    const fixed = createDatabaseClient({ connectionString: runtimeUrl, max: 1 });
    try {
      await fixed.pool.query("BEGIN");
      await fixed.pool.query("SET LOCAL search_path = fixture, pg_catalog, public");
      expect((await fixed.pool.query("SELECT clock_timestamp()=now() AS frozen")).rows[0].frozen).toBe(true);
      await fixed.pool.query(`UPDATE internal_email_idempotency
        SET first_submitted_at=now()-interval '23 hours' - $1::int * interval '1 millisecond'`, [delta]);
      const store = new PostgresIdempotencyStore(() => fixed.pool);
      setInternalEmailIdempotencyStoreForTests(store);
      await exercise(store);
      await fixed.pool.query("COMMIT");
    } finally {
      setInternalEmailIdempotencyStoreForTests(a);
      await fixed.close();
    }
  }

  for (const state of ["expired", "failed"]) {
    it.each([-1, 0, 1])(`enforces 23 hours for ${state} at offset %i ms`, async delta => {
      const { resend } = productionMail();
      await submitAndLoseReply(resend, state);
      await withFrozenClock(delta, async () => {
        const response = await post();
        if (delta < 0) {
          expect(response.status).toBe(202);
          expect(resend.mock.calls.map(([, opts]) => opts?.idempotencyKey)).toEqual([key]);
        } else {
          await assertError(response, 409, "blocked_reconciliation");
          expect(resend).not.toHaveBeenCalled();
        }
      });
      if (delta < 0) {
        expect((await read()).state).toBe("succeeded");
        return;
      }
      expect(await read()).toMatchObject({ state: "blocked_reconciliation", expires_at: null });
      await assertError(await post(), 409, "blocked_reconciliation");
      await admin.pool.query("UPDATE internal_email_idempotency SET created_at=now()-interval '500 hours'");
      expect((await b.sweep()).deleted).toBe(0);
      await assertError(await post(), 409, "blocked_reconciliation");
      expect(resend).not.toHaveBeenCalled();
    });

    it(`blocks a supplier change after submitted ${state}`, async () => {
      const { resend, smtp } = productionMail();
      await submitAndLoseReply(resend, state);
      vi.stubEnv("EMAIL_PROVIDER", "smtp");
      await assertError(await post(), 409, "blocked_reconciliation");
      expect(await read()).toMatchObject({ state: "blocked_reconciliation", provider: "resend", expires_at: null });
      expect(resend).not.toHaveBeenCalled();
      expect(smtp).not.toHaveBeenCalled();
    });
  }

  it.each([false, true])("rechecks after a real takeover crosses the cutoff, competing success %s", async success => {
    const { resend } = productionMail();
    await submitAndLoseReply(resend, "expired");
    const fixed = createDatabaseClient({ connectionString: runtimeUrl, max: 1 });
    try {
      const store = new PostgresIdempotencyStore(() => fixed.pool);
      setInternalEmailIdempotencyStoreForTests(store);
      await fixed.pool.query("BEGIN");
      await fixed.pool.query(`UPDATE internal_email_idempotency
        SET first_submitted_at=now()-interval '23 hours'+interval '1 millisecond'`);
      const mark = store.markSubmitted.bind(store);
      vi.spyOn(store, "markSubmitted").mockImplementationOnce(async (...args) => {
        const taken = await store.get(key);
        expect(taken).toMatchObject({ owner: args[1], resendExpired: false, state: "in_progress" });
        await fixed.pool.query("COMMIT");
        await second.pool.query("SELECT pg_sleep(0.005)");
        expect((await b.get(key))?.resendExpired).toBe(true);
        return mark(...args);
      });
      if (success) {
        const block = store.block.bind(store);
        vi.spyOn(store, "block").mockImplementationOnce(async (...args) => {
          expect(await b.finish(key, args[3]!, "succeeded")).toBe(true);
          return block(...args);
        });
      }
      const response = await post();
      if (success) {
        expect(response.status).toBe(202);
        expect(await response.json()).toMatchObject({ duplicate: true });
        expect((await read()).state).toBe("succeeded");
      } else {
        await assertError(response, 409, "blocked_reconciliation");
        expect(await read()).toMatchObject({ state: "blocked_reconciliation", expires_at: null });
      }
      expect(resend).not.toHaveBeenCalled();
    } finally {
      await fixed.close();
    }
  });

  it("sends once across two owners racing a submitted failure", async () => {
    const { resend } = productionMail();
    await submitAndLoseReply(resend, "failed");
    const both = signal();
    let waiting = 0;
    for (const replica of [a, b]) {
      const claim = replica.reserve.bind(replica);
      vi.spyOn(replica, "reserve").mockImplementationOnce(async (...args) => {
        if (++waiting === 2) both.resolve();
        await both.promise;
        return claim(...args);
      });
    }
    const firstReserve = signal();
    const get = a.get.bind(a);
    vi.spyOn(a, "get").mockImplementationOnce(async name => {
      firstReserve.resolve();
      return get(name);
    });
    const one = post();
    await firstReserve.promise;
    setInternalEmailIdempotencyStoreForTests(b);
    const replies = await Promise.all([one, post()]);
    expect(replies.map(r => r.status)).toContain(202);
    expect(replies.every(r => [202, 425].includes(r.status))).toBe(true);
    expect(resend).toHaveBeenCalledTimes(1);
    expect(await read()).toMatchObject({ state: "succeeded", attempt_count: 2 });
  });

  it.each([
    { command: "CONN", code: "ESOCKET", originalCode: "ECONNREFUSED" },
    { command: "AUTH PLAIN", responseCode: 535 },
    { command: "MAIL FROM", responseCode: 451 },
    { command: "RCPT TO", responseCode: 550 },
  ])("allows proven SMTP $command rejection to retry without refreshing submission", async error => {
    const { smtp } = productionMail();
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    smtp.mockRejectedValueOnce(Object.assign(new Error("private"), error));
    await assertError(await post(), 503, "upstream_unavailable");
    const row = await read();
    expect(row).toMatchObject({ state: "failed", submitted: expect.any(String), expires_at: null });
    expect((await post()).status).toBe(202);
    expect(smtp).toHaveBeenCalledTimes(2);
    expect(await read()).toMatchObject({ state: "succeeded", submitted: row.submitted });
  });

  it.each([{ command: "DATA" }, { code: "ESOCKET", command: "CONN" }, {}, { code: "ETIMEDOUT" }])(
    "blocks uncertain SMTP %j without retaining private diagnostics", async evidence => {
      const { smtp } = productionMail();
      vi.stubEnv("EMAIL_PROVIDER", "smtp");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      smtp.mockRejectedValueOnce(Object.assign(new Error("private"), evidence));
      await assertError(await post(), 409, "blocked_reconciliation");
      expect((await b.sweep()).deleted).toBe(0);
      await assertError(await post(), 409, "blocked_reconciliation");
      expect(smtp).toHaveBeenCalledTimes(1);
      expect(await read()).toMatchObject({ state: "blocked_reconciliation", expires_at: null });
      expect(warn).toHaveBeenCalledOnce();
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/private|fixture-1|tester/);
    },
  );

  it.each([false, true])("blocks a crashed SMTP submission unless completion wins (%s)", async success => {
    const { smtp } = productionMail();
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    const claim = await b.reserve(key, fingerprint, "smtp");
    if (claim.kind !== "claimed") throw new Error("expected first owner");
    expect(await b.markSubmitted(key, claim.owner, fingerprint, "smtp")).toBe(true);
    await expire();
    if (success) {
      const block = a.block.bind(a);
      vi.spyOn(a, "block").mockImplementationOnce(async (...args) => {
        expect(await b.finish(key, claim.owner, "succeeded")).toBe(true);
        return block(...args);
      });
    }
    const response = await post();
    if (success) {
      expect(response.status).toBe(202);
      expect((await read()).state).toBe("succeeded");
    } else {
      await assertError(response, 409, "blocked_reconciliation");
      expect(await b.finish(key, claim.owner, "succeeded")).toBe(false);
      expect((await read()).state).toBe("blocked_reconciliation");
    }
    expect(smtp).not.toHaveBeenCalled();
  });

  it("replays the documented offline transaction in 128-row pages without touching unconfirmed mail", async () => {
    const doc = await readFile(new URL("../../../../docs/configuration.md", import.meta.url), "utf8");
    const section = doc.split("**离线处理提交前崩溃的孤立记录**")[1]!;
    const [count, setup, batch] = Array.from(section.matchAll(/```sql\n([\s\S]*?)\n```/g), match => match[1]!);
    const db = await admin.pool.connect();
    try {
      await db.query(`INSERT INTO internal_email_idempotency
          (idempotency_key, owner_id, request_fingerprint, provider, attempt_count,
           state, created_at, lease_expires_at, first_submitted_at)
        SELECT label, label, 'test', 'smtp', 1,
          CASE WHEN label='unknown' THEN 'unrecognized' ELSE 'in_progress' END,
          now() - CASE WHEN label='recent' THEN interval '1 hour' ELSE interval '300 hours' END,
          now() + CASE label WHEN 'active' THEN interval '1 hour' WHEN 'margin' THEN -interval '168 hours 1 minute'
                  ELSE -interval '200 hours' END,
          CASE WHEN label='submitted' THEN now()-interval '250 hours' END
        FROM (
          SELECT unnest(ARRAY['unknown','recent','active','margin','submitted','unconfirmed']) AS label
          UNION ALL SELECT 'orphan-'||n FROM generate_series(1,129) n
        ) data`);
      expect((await db.query(count!)).rows[0].pending_review).toBe("130");
      await db.query(setup!);
      await db.query("INSERT INTO confirmed_unsent SELECT owner_id FROM internal_email_idempotency WHERE owner_id<>'unconfirmed'");
      for (const expected of [128, 129, 129]) {
        await db.query(batch!);
        const result = await db.query(`SELECT count(*)::int AS changed FROM internal_email_idempotency
          WHERE state='failed' AND idempotency_key LIKE 'orphan-%' AND lease_expires_at IS NULL
            AND expires_at >= now()+interval '72 hours 4 minutes'`);
        expect(result.rows[0].changed).toBe(expected);
      }
      const controls = await db.query(`SELECT state, count(*)::int AS n FROM internal_email_idempotency
        WHERE idempotency_key NOT LIKE 'orphan-%' GROUP BY state ORDER BY state`);
      expect(controls.rows).toEqual([{ state: "in_progress", n: 5 }, { state: "unrecognized", n: 1 }]);
      expect((await db.query(count!)).rows[0].pending_review).toBe("1");
      expect(send).not.toHaveBeenCalled();
    } finally {
      db.release(true);
    }
  });

  it("restores a rejected SMTP attempt when the caller deadline crosses during takeover", async () => {
    const { smtp } = productionMail();
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    smtp.mockRejectedValueOnce(Object.assign(new Error("private"), { command: "RCPT TO", responseCode: 550 }));
    await assertError(await post(), 503, "upstream_unavailable");
    const previous = await read();
    expect(previous).toMatchObject({ state: "failed", submitted: expect.any(String) });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sweep = a.sweep.bind(a);
    vi.spyOn(a, "sweep").mockImplementationOnce(async () => {
      const now = await sweep();
      return { ...now, nowMicros: now.nowMicros - 120_000_000n };
    });
    await assertError(await post(false, await stamp(-72 * 60 - 1)), 422, "retry_horizon_expired");
    expect(smtp).toHaveBeenCalledTimes(1);
    expect(await read()).toMatchObject({
      state: "failed", submitted: previous.submitted, attempt_count: 2, expires_at: null, lease_expires_at: null,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("rejects a caller deadline crossed during claim without a provider call", async () => {
    const sweep = a.sweep.bind(a);
    vi.spyOn(a, "sweep").mockImplementationOnce(async () => {
      const now = await sweep();
      return { ...now, nowMicros: now.nowMicros - 120_000_000n };
    });
    await assertError(await post(false, await stamp(-72 * 60 - 1)), 422, "retry_horizon_expired");
    expect(send).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({ state: "failed", submitted: null });
  });

  async function seedPage(count: number, prefix = "m") {
    await admin.pool.query(
      `INSERT INTO internal_email_idempotency
         (idempotency_key, state, request_fingerprint, provider, attempt_count, first_submitted_at)
       SELECT $1::text || lpad(i::text, 6, '0'), 'succeeded', 'fp', 'resend', 1, now() - interval '24 hours'
       FROM generate_series(1, $2::int) AS i`, [prefix, count],
    );
  }

  it("uses bounded primary-key scans before eligibility, even past 10,000 unrelated keys", async () => {
    await seedPage(10_000);
    await admin.pool.query("ANALYZE internal_email_idempotency");
    const initial = (await first.pool.query(reconciliationQuery())).rows[0];
    expect(initial).toMatchObject({ high: "m010000", last: "m000128", scanned: 128, blocked: 0, done: false });
    for (const cursor of [undefined, "m009850"]) {
      const query = reconciliationQuery(cursor ? { cursor, high: initial.high, started: initial.started } : undefined);
      const explain = await first.pool.query("EXPLAIN (ANALYZE, FORMAT JSON) " + query.text, query.values);
      const plan = JSON.stringify(explain.rows);
      expect(plan).toContain("internal_email_idempotency_pkey");
      expect(plan).not.toContain("Seq Scan");
      expect(plan).not.toContain("Rows Removed by Filter\":9850");
      expect(plan).toContain(cursor ? "m009850" : "Backward");
      expect(query.text).not.toMatch(/\bOFFSET\b/i);
    }
    const page = (await first.pool.query(reconciliationQuery({
      high: initial.high, started: initial.started, cursor: "m009850",
    }))).rows[0];
    expect(page).toMatchObject({ last: "m009978", started: initial.started, scanned: 128, blocked: 0 });
  });

  it("finishes each round despite high inserts, covers low inserts and newly expired keys, and restarts", async () => {
    await seedPage(256);
    await admin.pool.query(`UPDATE internal_email_idempotency SET state='failed',
      first_submitted_at=now()-interval '22 hours' WHERE idempotency_key='m000001'`);
    await admin.pool.query("UPDATE internal_email_idempotency SET state='failed' WHERE idempotency_key='m000256'");
    const scan = vi.fn(async (round?: Parameters<typeof reconciliationQuery>[0]) =>
      (await first.pool.query(reconciliationQuery(round))).rows[0]);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const timeout = vi.spyOn(globalThis, "setTimeout");
    const rotation = startEmailReconciliation(scan);
    try {
      async function page(n: number) {
        await vi.waitFor(() => expect(info).toHaveBeenCalledTimes(n));
        const row = await scan.mock.results[n - 1]!.value;
        expect(row.scanned).toBeLessThanOrEqual(128);
        return row;
      }
      async function advance(n: number) {
        await seedPage(129, "z" + n);
        const index = timeout.mock.calls.map(call => call[1]).lastIndexOf(60_000);
        const handle = timeout.mock.results[index]!.value as NodeJS.Timeout;
        expect(handle.hasRef()).toBe(false);
        clearTimeout(handle);
        const fire = timeout.mock.calls[index]![0] as () => void;
        fire();
        return page(n);
      }
      const start = await page(1);
      expect(start).toMatchObject({ high: "m000256", last: "m000128", done: false, blocked: 0 });
      await seedPage(1, "a");
      await admin.pool.query(`UPDATE internal_email_idempotency SET state='failed',
        first_submitted_at=now()-interval '23 hours' WHERE idempotency_key IN ('a000001','m000001')`);
      expect(await advance(2)).toMatchObject({ started: start.started, high: start.high, done: true, blocked: 1 });
      expect(await advance(3)).toMatchObject({ high: "z3000129", last: "m000127", blocked: 2 });
      for (let n = 4; n <= 7; n++) {
        expect(await advance(n)).toMatchObject({ high: "z3000129", done: n === 7 });
      }
      expect(info.mock.calls.map(call => call[1].pages)).toEqual([1, 2, 1, 2, 3, 4, 5]);
      expect((await admin.pool.query("SELECT count(*)::int AS n FROM internal_email_idempotency WHERE state='blocked_reconciliation'")).rows[0].n).toBe(3);
    } finally {
      await rotation.close();
      timeout.mockRestore();
    }
    await seedPage(1, "b");
    await admin.pool.query("UPDATE internal_email_idempotency SET state='failed' WHERE idempotency_key='b000001'");
    const restarted = startEmailReconciliation(scan);
    await restarted.close();
    expect(scan).toHaveBeenLastCalledWith(undefined);
    expect(info.mock.calls.at(-1)?.[1]).toMatchObject({ pages: 1, blocked: 1 });
    expect(send).not.toHaveBeenCalled();
  });

  it("ends on an empty page after the highest key disappears", async () => {
    await seedPage(129);
    const page = (await first.pool.query(reconciliationQuery())).rows[0];
    await admin.pool.query("DELETE FROM internal_email_idempotency WHERE idempotency_key=$1", [page.high]);
    const end = (await second.pool.query(reconciliationQuery({
      high: page.high, started: page.started, cursor: page.last,
    }))).rows[0];
    expect(end).toMatchObject({ scanned: 0, last: null, blocked: 0, done: true });
  });

  it("two replicas recheck success after waiting on a writer and only block eligible leases once", async () => {
    await seedPage(6);
    await admin.pool.query(`UPDATE internal_email_idempotency SET state='in_progress',
      lease_expires_at=now()-interval '1 minute', owner_id='worker'`);
    await admin.pool.query("UPDATE internal_email_idempotency SET provider='smtp' WHERE idempotency_key IN ('m000002','m000003')");
    await admin.pool.query("UPDATE internal_email_idempotency SET state='failed' WHERE idempotency_key='m000003'");
    await admin.pool.query("UPDATE internal_email_idempotency SET first_submitted_at=NULL WHERE idempotency_key='m000004'");
    await admin.pool.query("UPDATE internal_email_idempotency SET lease_expires_at=now()+interval '1 hour' WHERE idempotency_key='m000005'");
    const writer = await admin.pool.connect();
    try {
      await writer.query("BEGIN");
      await writer.query("UPDATE internal_email_idempotency SET state='succeeded' WHERE idempotency_key='m000001'");
      const scans = Promise.all([first, second].map(db => db.pool.query(reconciliationQuery())));
      try {
        await vi.waitFor(async () => {
          const waiting = await admin.pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE usename='mail_runtime' AND wait_event_type='Lock'`);
          expect(waiting.rows[0].n).toBe(2);
        }, { timeout: 5_000 });
      } finally {
        await writer.query("COMMIT");
      }
      const results = await scans;
      expect(results[0]!.rows[0].blocked + results[1]!.rows[0].blocked).toBe(2);
      const rows = await admin.pool.query("SELECT state FROM internal_email_idempotency ORDER BY idempotency_key");
      expect(rows.rows.map(row => row.state)).toEqual([
        "succeeded", "blocked_reconciliation", "failed", "in_progress", "in_progress", "blocked_reconciliation",
      ]);
      expect(send).not.toHaveBeenCalled();
    } finally {
      writer.release();
    }
  });
});
