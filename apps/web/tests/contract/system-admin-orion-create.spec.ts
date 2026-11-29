import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { createOrionTaskForSystemAdmin } from "../../lib/adapter/orion-admin-create";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-orion-create.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;
let server: Server;
let replyStatus = 200;
let idempotencyKeys: Array<string | undefined> = [];
let posts = 0;

function handle(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/v1/tasks" && req.method === "POST") {
    posts += 1;
    const idempotencyKey = req.headers["idempotency-key"];
    idempotencyKeys.push(Array.isArray(idempotencyKey) ? idempotencyKey[0] : idempotencyKey);
    if (replyStatus >= 500) {
      res.writeHead(replyStatus, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "failed" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      namespace: "orion.v1",
      version: 1,
      task_id: "task-1",
      attempt_id: "attempt-1",
      status: "accepted",
    }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-16 create Orion task", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.ORION2_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ORION2_JWT_HMAC_SECRET = "orion2-test-secret-at-least-32-characters";
    process.env.ORION2_ENVIRONMENT_ID = "env-1";
    process.env.ORION2_DEFAULT_TARGETS = "//app:lib";
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.ORION2_BASE_URL;
    delete process.env.ORION2_JWT_HMAC_SECRET;
    delete process.env.ORION2_ENVIRONMENT_ID;
    delete process.env.ORION2_DEFAULT_TARGETS;
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-16 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    idempotencyKeys = [];
    posts = 0;
  });

  it("rejects empty targets", async () => {
    await expect(createOrionTaskForSystemAdmin({ headers: new Headers(), targets: [], operationId: randomUUID() })).rejects.toThrow();
    expect(posts).toBe(0);
  });

  it("creates a task with operationId as Idempotency-Key", async () => {
    const operationId = randomUUID();
    await createOrionTaskForSystemAdmin({ headers: new Headers(), targets: ["//app:lib"], operationId });
    expect(posts).toBe(1);
    expect(idempotencyKeys).toEqual([operationId]);
  });

  it("returns 504 on upstream failure and does not retry", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(createOrionTaskForSystemAdmin({ headers: new Headers(), targets: ["//app:lib"], operationId })).rejects.toThrow();
    expect(posts).toBe(1);
    await expect(createOrionTaskForSystemAdmin({ headers: new Headers(), targets: ["//app:lib"], operationId })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(posts).toBe(1);
  });
});
