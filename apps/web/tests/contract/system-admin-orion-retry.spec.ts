import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { retryOrionTaskForSystemAdmin } from "../../lib/adapter/orion-admin-retry";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-orion-retry.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;
let server: Server;
let replyStatus = 200;
let posts = 0;

function handle(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/v1/tasks/task-1/retry" && req.method === "POST") {
    posts += 1;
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
      attempt_id: "attempt-2",
      status: "accepted",
    }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-29 retry Orion task", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.ORION2_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ORION2_JWT_HMAC_SECRET = "orion2-test-secret-at-least-32-characters";
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.ORION2_BASE_URL;
    delete process.env.ORION2_JWT_HMAC_SECRET;
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-29 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    posts = 0;
  });

  it("rejects invalid task id", async () => {
    await expect(retryOrionTaskForSystemAdmin({ headers: new Headers(), taskId: "bad id", operationId: randomUUID() })).rejects.toThrow();
    expect(posts).toBe(0);
  });

  it("retries a task and writes success audit with task id only", async () => {
    await retryOrionTaskForSystemAdmin({ headers: new Headers(), taskId: "task-1", operationId: randomUUID() });
    expect(posts).toBe(1);
    const audit = await getPool().query<{ result: string; target_ref: string }>(
      `select result, target_ref from system_admin_audit where action = 'orion.task.retry'`,
    );
    expect(audit.rows[0]?.result).toBe("success");
    expect(audit.rows[0]?.target_ref).toBe("task-1");
  });

  it("returns 504 on upstream failure and 409 UNKNOWN_OUTCOME on replay", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(retryOrionTaskForSystemAdmin({ headers: new Headers(), taskId: "task-1", operationId })).rejects.toThrow();
    expect(posts).toBe(1);
    await expect(retryOrionTaskForSystemAdmin({ headers: new Headers(), taskId: "task-1", operationId })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(posts).toBe(1);
  });
});
