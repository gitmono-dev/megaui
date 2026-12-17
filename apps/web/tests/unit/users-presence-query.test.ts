import { createDatabaseClient, type DatabaseClient } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import "@/lib/adapter/handlers/users";
import { dispatchMegaRequest } from "@/lib/adapter/dispatch";
import { deleteUserPresence, PRESENCE_TTL_MS, upsertUserPresence } from "@/lib/presence/store";

let instance: IsolatedPostgres;
let client: DatabaseClient;

vi.mock("@megaui/database", async (original) => ({
  ...await original<typeof import("@megaui/database")>(),
  getDb: () => client.db,
}));
vi.mock("@/lib/adapter/session", () => ({ resolveActorUserId: async () => "u_1" }));

const users = () => dispatchMegaRequest({
  method: "GET", segments: ["users"], searchParams: new URLSearchParams(),
  body: undefined, headers: new Headers(),
});

describe("GET users with shared presence", () => {
  beforeAll(async () => {
    instance = await createIsolatedPostgres();
    await instance.migrate();
    client = createDatabaseClient({ connectionString: instance.databaseUrl });
  }, 120_000);

  afterAll(async () => {
    try { await client?.close(); } finally { await instance?.destroy(); }
  }, 120_000);

  beforeEach(async () => {
    await client.pool.query(`DELETE FROM "user"`);
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([1, 100])("issues exactly one presence SELECT for %i users", async count => {
    await client.pool.query(`
      INSERT INTO "user" (id,name,email,email_verified)
      SELECT 'u_'||n, 'Name '||n, n||'@example.invalid',true FROM generate_series(1, $1) n
    `, [count]);
    const active = "u_" + count;
    await upsertUserPresence(active, client.db);
    const query = vi.spyOn(client.pool, "query");
    const result = await users();
    const reads = query.mock.calls.flatMap(call => {
      const [command, params] = call as unknown as [{ text: string }, unknown[]];
      return /\buser_presence\b/i.test(command.text) ? [{ text: command.text, params }] : [];
    });
    expect(reads).toHaveLength(1);
    expect(reads[0]!.text).toMatch(/^select /i);
    expect(new Set(reads[0]!.params[0] as string[])).toEqual(new Set(
      Array.from({ length: count }, (_, i) => "u_" + (i + 1)),
    ));
    expect(result).toHaveLength(count);
    expect(result).toMatchObject([
      { id: "u_1", isSelf: true, online: count === 1 },
      ...(count === 1 ? [] : [
        { id: active, isSelf: false, online: true },
        ...Array.from({ length: count - 2 }, () => ({ isSelf: false, online: false })),
      ]),
    ]);
    expect(JSON.stringify(result)).not.toContain("@example.invalid");
    expect(JSON.stringify(result)).not.toContain("last_seen_at");

    query.mockRestore();
    const durations: number[] = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      const read = await client.pool.query(reads[0]!.text, reads[0]!.params);
      durations.push(performance.now() - start);
      expect(read.rows).toEqual([{ user_id: active }]);
    }
    console.info("KUI27_BATCH_P95_MS", count, durations.sort((a, b) => a - b)[28]);

    if (count === 1) {
      // Run the exact captured SELECT against rows of known age in the same statement.
      const { text, params } = reads[0]!;
      expect(params[1]).toBe(45_000);
      for (const age of [PRESENCE_TTL_MS - 1, PRESENCE_TTL_MS, PRESENCE_TTL_MS + 1]) {
        const rows = await client.pool.query(`WITH user_presence AS (
          SELECT 'u_1' AS user_id, statement_timestamp() - $3 * interval '1 millisecond' AS last_seen_at
        ) ${text}`, [...params, age]);
        expect(rows.rowCount).toBe(age <= PRESENCE_TTL_MS ? 1 : 0);
      }
      await deleteUserPresence("u_1", client.db);
      expect(await users()).toMatchObject([{ id: "u_1", isSelf: true, online: false }]);
    }
  }, 60_000);
});
