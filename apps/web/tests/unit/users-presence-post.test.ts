import { createDatabaseClient, type DatabaseClient } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import "@/lib/adapter/handlers/users";
import { dispatchMegaRequest } from "@/lib/adapter/dispatch";
import { listOnlineUserIds } from "@/lib/presence/store";

const { database, actor } = vi.hoisted(() => ({ database: vi.fn(), actor: vi.fn() }));
vi.mock("@megaui/database", async original => ({
  ...await original<typeof import("@megaui/database")>(),
  getDb: database,
}));
vi.mock("@/lib/adapter/session", () => ({ resolveActorUserId: actor }));

function post(action: string) {
  return dispatchMegaRequest({
    method: "POST", segments: ["presence", action], headers: new Headers(),
    searchParams: new URLSearchParams(), body: { userId: "another-user" },
  });
}

beforeEach(() => {
  database.mockReset();
  actor.mockReset().mockResolvedValue("session-user");
});

describe.each(["heartbeat", "offline"])("POST presence/%s", action => {
  it("waits for the database write before acknowledging the session user", async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const execute = vi.fn(() => pending);
    const where = vi.fn(() => pending);
    database.mockReturnValue({ execute, delete: () => ({ where }) });
    const response = post(action);
    const settled = vi.fn();
    void response.then(settled, settled);
    await new Promise(resolve => setImmediate(resolve));
    expect(execute).toHaveBeenCalledTimes(action === "heartbeat" ? 1 : 0);
    expect(where).toHaveBeenCalledTimes(action === "offline" ? 1 : 0);
    expect(settled).not.toHaveBeenCalled();
    finish();
    await expect(response).resolves.toEqual({ ok: true, userId: "session-user", online: action === "heartbeat" });
  });

  it("propagates a rejected database promise", async () => {
    const failure = new Error("presence write rejected");
    const write = vi.fn().mockRejectedValue(failure);
    database.mockReturnValue({ execute: write, delete: () => ({ where: write }) });
    await expect(post(action)).rejects.toBe(failure);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("refuses an unauthenticated write before opening the database", async () => {
    actor.mockResolvedValue(null);
    await expect(post(action)).rejects.toThrow("Authentication required");
    expect(database).not.toHaveBeenCalled();
  });
});

describe("presence writes observed by another database client", () => {
  let instance: IsolatedPostgres;
  let writer: DatabaseClient;
  let reader: DatabaseClient;

  beforeAll(async () => {
    instance = await createIsolatedPostgres();
    await instance.migrate();
    writer = createDatabaseClient({ connectionString: instance.databaseUrl });
    reader = createDatabaseClient({ connectionString: instance.databaseUrl });
    await writer.pool.query(`INSERT INTO "user" (id,name,email,email_verified) VALUES
       ('session-user','A','a@example.invalid',true), ('another-user','B','b@example.invalid',true)`);
  }, 120_000);

  afterAll(async () => {
    try { await Promise.all([writer?.close(), reader?.close()]); } finally { await instance?.destroy(); }
  }, 120_000);

  it("updates only the session user and makes each completed write visible", async () => {
    database.mockReturnValue(writer.db);
    const online = () => listOnlineUserIds(["session-user", "another-user"], reader.db);
    const samples: Record<string, number[]> = { heartbeat: [], offline: [] };
    for (let i = 0; i < 30; i++) {
      for (const action of ["heartbeat", "offline"]) {
        const start = performance.now();
        const result = await post(action);
        samples[action]!.push(performance.now() - start);
        expect(result).toEqual({ ok: true, userId: "session-user", online: action === "heartbeat" });
        expect(await online()).toEqual(action === "heartbeat" ? ["session-user"] : []);
      }
    }
    for (const [action, values] of Object.entries(samples)) {
      console.info("KUI33_WRITE_P95_MS", action, values.sort((a, b) => a - b)[28]);
    }
  }, 60_000);
});
