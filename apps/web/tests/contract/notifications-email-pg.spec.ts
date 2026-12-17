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

function post(changed = false) {
  return POST(new Request("http://localhost/api/internal/notifications/email", {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, "idempotency-key": key },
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
});
