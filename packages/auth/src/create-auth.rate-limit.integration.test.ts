// KUI-08: the real Better Auth handler and database adapter, with separate pools per replica.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { checkRuntimeRoleScope, createDatabaseClient, rateLimit, type DatabaseClient } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import type { EmailSender } from "@megaui/email";
import { createAuth, type Auth } from "./create-auth";

const baseURL = "http://127.0.0.1:3000";
const secret = randomBytes(32).toString("hex");
const clients: DatabaseClient[] = [];
let isolated: IsolatedPostgres;
let admin: Pool;
let first: Auth;
let second: Auth;
const stats = new AsyncLocalStorage<{ statements: number; operations: number[]; retries: number }>();
const sweeps: { text: string; values: number[] }[] = [];
const transactions: string[] = [];
let onSweep: (() => Promise<void>) | undefined;
const sweepTimes: number[] = [];

function replica(client: DatabaseClient) {
  return createAuth({
    baseURL, secret, appName: "test", db: client.db, nodeEnv: "production",
    email: { sendVerificationEmail: vi.fn(), sendResetPasswordEmail: vi.fn() } as unknown as EmailSender,
  });
}

function observe(pool: Pool) {
  pool.query = new Proxy(pool.query, {
    apply(target, self, args) {
      const sample = stats.getStore();
      const start = performance.now();
      const result = Reflect.apply(target, self, args);
      if (!sample || !(result instanceof Promise)) return result;
      sample.statements++;
      return result.catch((error: unknown) => {
        if ((error as { code?: string }).code === "23505") sample.retries++;
        throw error;
      }).finally(() => sample.operations.push(performance.now() - start));
    },
  });
  pool.on("connect", (connection) => {
    connection.query = new Proxy(connection.query, {
      apply(target, self, args) {
        const text: string = typeof args[0] === "string" ? args[0] : args[0].text;
        if (/^\s*WITH page AS MATERIALIZED/i.test(text)) {
          sweeps.push({ text, values: args[1] });
          const execute = async () => {
            await onSweep?.();
            const start = Date.now();
            try { return await Reflect.apply(target, self, args); }
            finally { sweepTimes.push(Date.now() - start); }
          };
          return execute();
        }
        if (/^(begin|rollback|commit|set local|select pg_try_advisory)/i.test(text)) transactions.push(text.toLowerCase());
        return Reflect.apply(target, self, args);
      },
    });
  });
}

async function send(auth: Auth, path = "sign-in/email", ip = "192.0.2.10") {
  const sample = { statements: 0, retries: 0, operations: [] as number[] };
  const start = performance.now();
  // Invalid form data exercises admission without issuing a real login or sending mail.
  const response = await stats.run(sample, () => auth.handler(new Request(`${baseURL}/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, Origin: baseURL },
    body: "{}",
  })));
  return { ...sample, status: response.status, ms: performance.now() - start };
}

function p95(ms: number[]) {
  return Number([...ms].sort((a, b) => a - b)[Math.ceil(ms.length * 0.95) - 1]!.toFixed(3));
}

const cleanup = async (auth: Auth, cutoff: number) => (await auth.$context).adapter.deleteMany({
  model: "rateLimit", where: [{ field: "lastRequest", operator: "lt", value: cutoff }],
});

async function seed(cutoff: number, age = 10_000) {
  await admin.query(`insert into rate_limit(id, key, count, last_request)
    select i::text, i::text, 1, $1::bigint - $2::bigint + i - 10000
      from generate_series(1,10000) i`, [cutoff, age]);
  await admin.query(`insert into rate_limit values ('boundary','boundary',1,$1), ('active','active',1,$2)`,
    [cutoff, cutoff + 30_000]);
  await admin.query("analyze rate_limit");
}

async function remaining() {
  return Number((await admin.query("select count(*) from rate_limit")).rows[0].count);
}

async function locked(sql: string, run: () => Promise<void>) {
  const holder = await admin.connect();
  try {
    await holder.query("begin");
    await holder.query(sql);
    await run();
  } finally {
    try { await holder.query("rollback"); } finally { holder.release(); }
  }
}

type Plan = { "Index Name"?: string; "Actual Loops": number; "Actual Rows": number; "Subplan Name"?: string; Plans?: Plan[] };
function nodes(plan: Plan): Plan[] {
  return [plan, ...(plan.Plans ?? []).flatMap(nodes)];
}

describe("KUI-08 shared PostgreSQL admission and bounded expiry", () => {
  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    admin = new Pool({ connectionString: isolated.databaseUrl });
    admin.on("error", () => {});
    const url = new URL(isolated.databaseUrl);
    url.username = "auth_runtime";
    url.password = randomBytes(16).toString("hex");
    await admin.query(`create role auth_runtime login password '${url.password}';
      grant usage on schema public to auth_runtime;
      grant select, insert, update, delete on rate_limit, verification to auth_runtime`);
    for (let i = 0; i < 2; i++) {
      const client = createDatabaseClient({ connectionString: url.toString() });
      clients.push(client);
      observe(client.pool);
      expect(await checkRuntimeRoleScope(client.pool, { nodeEnv: "production" })).toEqual([]);
    }
  }, 120_000);

  afterAll(async () => {
    try {
      await Promise.all([...clients.map(c => c.close()), admin?.end()]);
    } finally {
      await isolated?.destroy();
    }
  }, 120_000);

  beforeEach(async () => {
    await admin.query("truncate rate_limit");
    first = replica(clients[0]!);
    second = replica(clients[1]!);
    await Promise.all([first.$context, second.$context]);
    sweeps.length = transactions.length = sweepTimes.length = 0;
  });

  afterEach(() => vi.restoreAllMocks());

  it("shares the exact threshold, rejects on both replicas and recovers after a reset", async () => {
    for (const auth of [first, second]) {
      expect(auth.options.rateLimit).toMatchObject({ enabled: true, storage: "database" });
      const options = (await auth.$context).adapter.options as unknown as { schema: { rateLimit: unknown } };
      expect(options.schema.rateLimit).toBe(rateLimit);
    }
    const warm = [await send(first), await send(second)];
    expect(warm.map(r => r.status)).toEqual([400, 400]);
    expect(warm.map(r => r.statements)).toEqual([2, 2]);
    expect((await send(first)).status).toBe(400);
    for (const auth of [second, first]) expect((await send(auth)).status).toBe(429);
    await admin.query("truncate rate_limit");
    const baseline = [];
    for (let i = 1; i <= 20; i++) baseline.push(await send(first, "sign-in/email", `198.51.100.${i}`));
    expect(baseline.every(r => r.statements === 2 && r.status === 400)).toBe(true);
    await admin.query("truncate rate_limit");
    const race = await Promise.all(Array.from({ length: 12 }, (_, i) => send(i % 2 ? first : second)));
    expect(race.filter(r => r.status === 400)).toHaveLength(3);
    expect(race.filter(r => r.status === 429)).toHaveLength(9);
    expect((await admin.query("select count from rate_limit")).rows).toEqual([{ count: 3 }]);
    for (const auth of [first, second]) expect((await send(auth)).status).toBe(429);
    expect(sweeps).toHaveLength(0);
    await admin.query("update rate_limit set last_request = $1", [Date.now() - 11_000]);
    const before = Date.now();
    const reset = await send(second);
    expect(reset.status).toBe(400);
    expect(sweeps).toHaveLength(1);
    expect(sweeps[0]!.values[0]).toBeGreaterThanOrEqual(before - 60_000);
    expect(sweeps[0]!.values[0]).toBeLessThanOrEqual(Date.now() - 60_000);
    expect((await admin.query("select count from rate_limit")).rows).toEqual([{ count: 1 }]);
    console.info("KUI08_ADMISSION", {
      normal: warm.map(r => r.statements), pointP95: p95(baseline.flatMap(r => r.operations)),
      race: race.map(r => r.statements), peakRetries: Math.max(...race.map(r => r.retries)),
      raceP95: p95(race.map(r => r.ms)), resetMs: reset.ms, sweeps: sweeps.length, sweepSqlMs: sweepTimes,
    });
  });

  it.each(["send-verification-email", "request-password-reset"])("retains the one-per-minute rule for %s", async path => {
    expect((await send(first, path)).status).toBe(400);
    expect((await send(second, path)).status).toBe(429);
    await admin.query("update rate_limit set last_request = $1", [Date.now() - 30_000]);
    expect((await send(first, path)).status).toBe(429);
    await admin.query("update rate_limit set last_request = $1", [Date.now() - 61_000]);
    expect((await send(second, path)).status).toBe(400);
  });

  it("rejects unknown predicates before SQL, and delegates other models unchanged", async () => {
    const { adapter } = await first.$context;
    const filter = { field: "lastRequest", operator: "lt" as const, value: Date.now() - 60_000 };
    const query = vi.spyOn(clients[0]!.pool, "query");
    const connect = vi.spyOn(clients[0]!.pool, "connect");
    for (const where of [[], [filter, filter], [{ ...filter, field: "count" }], [{ ...filter, value: "1" }],
      [{ ...filter, operator: "lte" as const }], [{ ...filter, value: NaN }], [{ ...filter, value: Date.now() + 60_000 }],
      [{ ...filter, connector: "OR" as const }]]) {
      await expect(adapter.deleteMany({ model: "rateLimit", where })).rejects.toThrow("RATE_LIMIT_INVALID_CLEANUP");
    }
    expect(query).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(transactions).toHaveLength(0);
    await adapter.create({ model: "verification", data: {
      identifier: "cleanup-test", value: "test", expiresAt: new Date(Date.now() + 10_000),
    } });
    expect(await adapter.deleteMany({ model: "verification", where: [{ field: "identifier", value: "cleanup-test" }] })).toBe(1);
    expect(sweeps).toHaveLength(0);
  });

  it("locks only the original 128 keys, skips conflicts and advances on a later minute", async () => {
    const cutoff = Date.now() - 60_000;
    await seed(cutoff);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const timings: number[] = [];
    const lockedPage = "select id from rate_limit order by last_request limit 1024 for update";
    await locked(lockedPage, async () => {
      const t = performance.now();
      expect(await cleanup(first, cutoff)).toBe(0);
      timings.push(performance.now() - t);
      expect(await remaining()).toBe(10_002);
      const { text, values } = sweeps[0]!;
      expect(values).toEqual([cutoff, cutoff, cutoff]);
      const result = await clients[0]!.pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${text}`, values);
      const plan = nodes(result.rows[0]["QUERY PLAN"][0].Plan);
      const page = plan.find(n => n["Subplan Name"] === "CTE page")!;
      const locks = plan.find(n => n["Subplan Name"] === "CTE locked")!;
      const lookups = nodes(locks).find(n => n["Index Name"] === "rate_limit_pkey")!;
      expect(page["Actual Rows"]).toBe(128);
      expect(nodes(page).some(n => n["Index Name"] === "rate_limit_last_request_idx")).toBe(true);
      expect(locks["Actual Rows"]).toBe(0);
      expect(lookups["Actual Loops"]).toBe(128);
      expect(await remaining()).toBe(10_002);
      console.info("KUI08_LOCKS", { candidates: page["Actual Rows"], loops: lookups["Actual Loops"], removed: 0 });
      const clock = vi.spyOn(performance, "now");
      for (let minute = 1; minute <= 4; minute++) {
        const start = Date.now();
        clock.mockReturnValue(Math.ceil(t) + minute * 61_000 + 2000);
        expect(await cleanup(first, cutoff)).toBe(0);
        timings.push(Date.now() - start);
      }
      clock.mockRestore();
    });
    expect(warnings).toHaveBeenCalledWith("RATE_LIMIT_CLEANUP_LAG", {
      candidates: 128, removed: 0, oldestMs: cutoff - 19_999, consecutiveFullPages: 3,
    });
    expect(await cleanup(first, cutoff)).toBe(0);
    expect(sweeps).toHaveLength(5);
    await admin.query("update rate_limit set last_request = $1 where id = '1'", [cutoff]);
    expect(await cleanup(second, cutoff)).toBe(128);
    expect(await remaining()).toBe(9874);
    const kept = await admin.query("select id from rate_limit where id in ('1','2','129','130','active','boundary') order by id");
    expect(kept.rows.map(r => r.id)).toEqual(["1", "130", "active", "boundary"]);
    console.info("KUI08_LOCKED_P95", p95(timings));
  });

  it("excludes a concurrent replica while the first transaction holds the advisory lock", async () => {
    const cutoff = Date.now() - 60_000;
    await seed(cutoff);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Pause at the client boundary after the real lock query and before sending the page query.
    let competing: number | undefined;
    onSweep = async () => {
      onSweep = undefined;
      competing = await cleanup(second, cutoff);
    };
    try {
      expect(await cleanup(first, cutoff)).toBe(128);
      expect(competing).toBe(0);
      expect(sweeps).toHaveLength(1);
      expect(warnings).toHaveBeenCalledWith("RATE_LIMIT_CLEANUP_BUSY", { removed: 0 });
      expect(await remaining()).toBe(9874);
    } finally {
      onSweep = undefined;
    }
  });

  it("uses a transaction try-lock across replicas and applies cooldown even on rollback", async () => {
    const cutoff = Date.now() - 60_000;
    await seed(cutoff, 3_700_000);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const now = performance.now();
    await locked("select pg_advisory_xact_lock(1920299621,39)", async () => {
      const results = await Promise.all([cleanup(first, cutoff), cleanup(first, cutoff), cleanup(second, cutoff)]);
      expect(results).toEqual([0, 0, 0]);
    });
    expect(sweeps).toHaveLength(0);
    expect(transactions.filter(s => s === "rollback")).toHaveLength(2);
    expect(warnings).toHaveBeenCalledWith("RATE_LIMIT_CLEANUP_BUSY", { removed: 0 });
    expect(await cleanup(first, cutoff)).toBe(0);
    const clock = vi.spyOn(performance, "now");
    clock.mockReturnValue(now + 59_999);
    expect(await cleanup(second, cutoff)).toBe(0);
    expect(sweeps).toHaveLength(0);
    clock.mockReturnValue(now + 61_000);
    expect(await cleanup(first, cutoff)).toBe(128);
    expect(sweeps).toHaveLength(1);
    expect(warnings).toHaveBeenCalledWith("RATE_LIMIT_CLEANUP_LAG", {
      candidates: 128, removed: 128, oldestMs: cutoff - 3_709_999, consecutiveFullPages: 1,
    });
    expect(await remaining()).toBe(9874);
  });

  it("rolls back timed-out sweeps without changing the completed decision", async () => {
    const cutoff = Date.now() - 60_000;
    await seed(cutoff);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    await admin.query(`create function delay_cleanup() returns trigger language plpgsql as $$
      begin perform pg_sleep(1); return null; end $$;
      create trigger wait_for_timeout before delete on rate_limit for each statement execute function delay_cleanup()`);
    const durations: number[] = [];
    const now = performance.now();
    try {
      await send(first);
      await admin.query("update rate_limit set last_request = $1 where count = 1 and last_request > $2", [Date.now() - 11_000, cutoff + 30_000]);
      expect((await send(first)).status).toBe(400);
      expect(sweeps).toHaveLength(1);
      expect(transactions).toContain("set local lock_timeout = '20ms'");
      expect(transactions).toContain("set local statement_timeout = '100ms'");
      expect(transactions).toContain("rollback");
      const clock = vi.spyOn(performance, "now");
      for (let minute = 1; minute <= 5; minute++) {
        clock.mockReturnValue(Math.ceil(now) + minute * 61_000 + 2000);
        const start = Date.now();
        expect(await cleanup(first, cutoff)).toBe(0);
        expect(sweeps).toHaveLength(minute + 1);
        durations.push(Date.now() - start);
        expect(await cleanup(first, cutoff)).toBe(0);
      }
      expect(sweeps).toHaveLength(6);
      expect(warnings).toHaveBeenCalledWith("RATE_LIMIT_CLEANUP_FAILED", { removed: 0 });
      expect(await remaining()).toBe(10_003);
    } finally {
      await admin.query("drop trigger wait_for_timeout on rate_limit; drop function delay_cleanup()");
    }
    vi.spyOn(performance, "now").mockReturnValue(now + 7 * 60_000);
    expect(await cleanup(first, cutoff)).toBe(128);
    console.info("KUI08_TIMEOUT_P95", p95(durations));
  });

  it("runs the documented operator SQL only on confirmation, one bounded page per transaction", async () => {
    const guide = readFileSync(new URL("../../../docs/configuration.md", import.meta.url), "utf8");
    const command = guide.split("### 人工清理一页")[1]!.split("```sql\n")[1]!.split("```")[0]!;
    const confirmed = command.replace("confirmed boolean := false", "confirmed boolean := true");
    const run = confirmed.replace("longest_window_seconds bigint := NULL", "longest_window_seconds bigint := 60");
    const cutoff = Date.now() - 60_000;
    await seed(cutoff);
    await admin.query("update rate_limit set last_request = $1 where id = 'boundary'", [Date.now()]);
    const connection = await clients[0]!.pool.connect();
    const rejects = async (text: string, code: string) => {
      try { await expect(connection.query(text)).rejects.toMatchObject({ code }); }
      finally { await connection.query("rollback"); }
    };
    try {
      await rejects(confirmed, "P0001");
      await rejects(run.replace(":= true", ":= false"), "P0001");
      await rejects(run.replace(":= 60", ":= 59"), "P0001");
      await locked("select pg_advisory_xact_lock(1920299621,39)", () => rejects(run, "P0001"));
      await locked("lock table rate_limit in access exclusive mode", () => rejects(run, "55P03"));
      await locked("select id from rate_limit order by last_request limit 1024 for update", async () => {
        await connection.query(run);
        expect(await remaining()).toBe(10_002);
      });
      await connection.query(run);
      expect(await remaining()).toBe(9874);
      expect((await admin.query("select id from rate_limit where id in ('active','boundary')")).rowCount).toBe(2);
    } finally {
      connection.release();
    }
  });
});
