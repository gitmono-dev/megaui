import { randomBytes } from "node:crypto";

import { checkRuntimeRoleScope, createDatabaseClient, type DatabaseClient } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteUserPresence,
  isUsersOnlineMap,
  listOnlineUserIds,
  PRESENCE_TTL_MS,
  upsertUserPresence,
} from "@/lib/presence/store";

describe("shared presence for a user across Web replicas", () => {
  let instance: IsolatedPostgres;
  let admin: DatabaseClient;
  let first: DatabaseClient;
  let second: DatabaseClient;

  beforeAll(async () => {
    instance = await createIsolatedPostgres();
    await instance.migrate();
    admin = createDatabaseClient({ connectionString: instance.databaseUrl });
    const url = new URL(instance.databaseUrl);
    url.username = "presence_runtime";
    url.password = randomBytes(16).toString("hex");
    await admin.pool.query(`
      CREATE ROLE presence_runtime LOGIN PASSWORD '${url.password}';
      GRANT USAGE ON SCHEMA public TO presence_runtime;
      GRANT SELECT (id), UPDATE (id) ON "user" TO presence_runtime;
      GRANT SELECT, INSERT, UPDATE, DELETE ON user_presence TO presence_runtime
    `);
    first = createDatabaseClient({ connectionString: url.href });
    second = createDatabaseClient({ connectionString: url.href });
    for (const replica of [first, second]) {
      expect(await checkRuntimeRoleScope(replica.pool, { nodeEnv: "production" })).toEqual([]);
    }
  }, 120_000);

  afterAll(async () => {
    try {
      await Promise.all([first?.close(), second?.close(), admin?.close()]);
    } finally {
      await instance?.destroy();
    }
  }, 120_000);

  beforeEach(async () => {
    await admin.pool.query(`
      DELETE FROM "user";
      INSERT INTO "user" (id, name, email, email_verified)
        VALUES ('a','A','a@example.invalid',true), ('b','B','b@example.invalid',true);
      INSERT INTO account (id, account_id, provider_id, user_id)
        VALUES ('p1','external-1','feishu','a'), ('p2','external-2','github','a');
    `);
  });

  afterEach(() => vi.restoreAllMocks());

  it("shares one row across providers, survives unlinking, and follows user deletion", async () => {
    const { rows } = await admin.pool.query<{ user_id: string }>("SELECT user_id FROM account ORDER BY id");
    expect(rows).toEqual([{ user_id: "a" }, { user_id: "a" }]);
    await Promise.all([
      upsertUserPresence(rows[0]!.user_id, first.db),
      upsertUserPresence(rows[1]!.user_id, second.db),
    ]);
    const keys = async () => (await admin.pool.query("SELECT user_id FROM user_presence")).rows;
    expect(await keys()).toEqual([{ user_id: "a" }]);
    await admin.pool.query("DELETE FROM account WHERE id = 'p1'");
    expect(await keys()).toEqual([{ user_id: "a" }]);
    expect(await listOnlineUserIds(["a", "b"], second.db)).toEqual(["a"]);
    await admin.pool.query(`DELETE FROM "user" WHERE id = 'a'`);
    expect(await keys()).toEqual([]);
    expect(await listOnlineUserIds(["a"], first.db)).toEqual([]);
  });

  it("expires after 45 seconds, refreshes the same row and removes it immediately on offline", async () => {
    expect(PRESENCE_TTL_MS).toBe(45_000);
    await upsertUserPresence("a", first.db);
    expect(await listOnlineUserIds(["a"], second.db)).toEqual(["a"]);
    await admin.pool.query("UPDATE user_presence SET last_seen_at = now() - interval '46 seconds'");
    expect(await listOnlineUserIds(["a"], second.db)).toEqual([]);
    await upsertUserPresence("a", second.db);
    expect(await listOnlineUserIds(["a"], first.db)).toEqual(["a"]);
    await deleteUserPresence("a", first.db);
    expect(await listOnlineUserIds(["a"], second.db)).toEqual([]);
    expect((await admin.pool.query("SELECT user_id FROM user_presence")).rowCount).toBe(0);
  });

  it("treats missing users, account IDs and blanks as offline without swallowing unrelated failures", async () => {
    const ids = ["", "  ", "unknown", "external-1", "p1", " a "];
    for (const id of ids) {
      await upsertUserPresence(id, first.db);
      await deleteUserPresence(id, second.db);
    }
    expect(await listOnlineUserIds([], first.db)).toEqual([]);
    expect(await isUsersOnlineMap(ids, second.db)).toEqual(new Map(ids.map(id => [id, false])));
    expect((await admin.pool.query("SELECT user_id FROM user_presence")).rowCount).toBe(0);
    const failure = new Error("database unavailable");
    vi.spyOn(first.db, "execute").mockRejectedValueOnce(failure);
    await expect(upsertUserPresence("a", first.db)).rejects.toBe(failure);
  });

  it("allows a deletion racing the heartbeat to commit without an orphan or an FK error", async () => {
    const deleting = await admin.pool.connect();
    try {
      await deleting.query("BEGIN");
      await deleting.query(`DELETE FROM "user" WHERE id = 'a'`);
      const pending = upsertUserPresence("a", second.db);
      try {
        await vi.waitFor(async () => {
          const res = await admin.pool.query(`SELECT 1 FROM pg_stat_activity WHERE usename = 'presence_runtime'
              AND wait_event_type = 'Lock' AND query LIKE '%INSERT INTO "user_presence"%'`);
          expect(res.rowCount).toBe(1);
        }, { timeout: 5000 });
      } finally {
        await deleting.query("COMMIT");
        await pending;
      }
    } finally {
      await deleting.query("ROLLBACK");
      deleting.release();
    }
    expect(await listOnlineUserIds(["a"], first.db)).toEqual([]);
  });

  it("uses one indexed batch read for the requested users, with duplicates and expired rows", async () => {
    await admin.pool.query(`
      INSERT INTO "user" (id,name,email,email_verified)
        SELECT 'u'||i,'Name',i||'@example.invalid',true FROM generate_series(1,10000) i;
      INSERT INTO user_presence SELECT id, now() - interval '1 hour' FROM "user";
      ANALYZE user_presence
    `);
    await upsertUserPresence("a", first.db);
    await upsertUserPresence("u1", second.db);
    const ids = ["a", "b", "a", "missing", "u2"];
    const query = vi.spyOn(second.pool, "query");
    expect(await isUsersOnlineMap(ids, second.db)).toEqual(
      new Map([["a", true], ["b", false], ["missing", false], ["u2", false]]),
    );
    expect(query).toHaveBeenCalledTimes(1);
    const [config, params] = query.mock.calls[0] as unknown as [{ text: string }, unknown[]];
    expect(config.text).toMatch(/last_seen_at" >= statement_timestamp/i);
    expect(params).toEqual([["a", "b", "missing", "u2"], 45_000]);
    const plan = await admin.pool.query("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + config.text, params);
    expect(JSON.stringify(plan.rows)).toMatch(/user_presence_(?:pkey|last_seen_at_idx)/);
    const durations: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t = performance.now();
      const result = await listOnlineUserIds(ids, second.db);
      durations.push(performance.now() - t);
      expect(result).toEqual(["a"]);
    }
    console.info("KUI09_BATCH_P95_MS", durations.sort((a, b) => a - b)[28]);
  });
});
