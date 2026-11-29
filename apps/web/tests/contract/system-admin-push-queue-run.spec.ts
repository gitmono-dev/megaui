import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { compensatePushQueueAction, runPushQueueAction } from "../../lib/adapter/mega2/push-queue-run";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-push-queue-run.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;
let server: Server;
let replyStatus = 200;
let paused = false;
let posts: string[] = [];

function handle(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/api/v1/admin/me") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { is_admin: true }, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/push-queue/snapshot") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { paused }, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/push-queue/pause" && req.method === "POST") {
    posts.push("pause");
    paused = true;
    if (replyStatus >= 500) {
      res.writeHead(replyStatus, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "failed" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: null, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/push-queue/resume" && req.method === "POST") {
    posts.push("resume");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: null, err_message: "" }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-26 push queue run", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.MEGA2_PUBLIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.MEGA2_PUBLIC_BASE_URL;
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-26 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    paused = false;
    posts = [];
  });

  it("pauses a running queue and compensates with resume", async () => {
    const operationId = randomUUID();
    await runPushQueueAction({ headers: new Headers(), action: "pause", operationId });
    expect(posts).toEqual(["pause"]);

    await compensatePushQueueAction({ headers: new Headers(), operationId, newOperationId: randomUUID() });
    expect(posts).toEqual(["pause", "resume"]);
  });

  it("does not resume when the queue is already paused", async () => {
    paused = true;
    await runPushQueueAction({ headers: new Headers(), action: "pause", operationId: randomUUID() });
    expect(posts).toEqual([]);
  });

  it("returns 504 on upstream failure and does not retry a paused queue", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(runPushQueueAction({ headers: new Headers(), action: "pause", operationId })).rejects.toThrow();
    expect(posts).toEqual(["pause"]);
    const replay = await runPushQueueAction({ headers: new Headers(), action: "pause", operationId });
    expect(replay.ran).toBe(true);
    expect(posts).toEqual(["pause"]);
  });
});
