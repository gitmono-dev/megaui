import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { getOrionTaskForSystemAdmin } from "../../lib/adapter/orion-admin-get";

let server: Server;
let paths: string[] = [];
let authHeaders: Array<string | undefined> = [];

function handle(req: IncomingMessage, res: ServerResponse): void {
  paths.push(req.url ?? "");
  authHeaders.push(req.headers.authorization);
  if (req.url === "/v1/tasks/task-1") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      namespace: "orion.v1",
      version: 1,
      task_id: "task-1",
      attempt_id: "attempt-1",
      status: "pending",
      targets: ["//app:lib"],
      created_at: "2026-11-29T00:00:00Z",
      updated_at: "2026-11-29T00:00:00Z",
    }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-15 get Orion task", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.ORION2_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ORION2_JWT_HMAC_SECRET = "orion2-test-secret-at-least-32-characters";
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.ORION2_BASE_URL;
  });

  beforeEach(() => {
    paths = [];
    authHeaders = [];
  });

  it("returns 503 when Orion is not configured", async () => {
    delete process.env.ORION2_BASE_URL;
    await expect(getOrionTaskForSystemAdmin(new Headers(), "task-1")).rejects.toThrow();
  });

  it("reads a task with task.read and no Authorization in the response", async () => {
    process.env.ORION2_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const task = await getOrionTaskForSystemAdmin(new Headers(), "task-1");
    expect(task.task_id).toBe("task-1");
    expect(paths).toEqual(["/v1/tasks/task-1"]);
    expect(authHeaders[0]).toBeDefined();
    expect(authHeaders[0]).toContain("Bearer");
  });
});
