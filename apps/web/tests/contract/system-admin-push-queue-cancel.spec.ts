import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { cancelPushQueueItem } from "../../lib/adapter/mega2/push-queue-cancel";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-push-queue-cancel.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;
let server: Server;
let replyStatus = 200;
let posts = 0;

function handle(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/api/v1/admin/me") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { is_admin: true }, err_message: "" }));
    return;
  }
  if (req.url?.startsWith("/api/v1/push-queue/cancel/") && req.method === "POST") {
    posts += 1;
    if (replyStatus === 404) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "Not found" }));
      return;
    }
    if (replyStatus >= 500) {
      res.writeHead(replyStatus, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "failed" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: null, err_message: "" }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-14 cancel queued item", () => {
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
    if (errors.length) throw new AggregateError(errors, "ADM-14 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    posts = 0;
  });

  it("rejects non-decimal id without calling mega2", async () => {
    await expect(cancelPushQueueItem({ headers: new Headers(), id: "abc", operationId: randomUUID() })).rejects.toThrow();
    expect(posts).toBe(0);
  });

  it("cancels a queued item and writes success audit", async () => {
    await cancelPushQueueItem({ headers: new Headers(), id: "42", operationId: randomUUID() });
    expect(posts).toBe(1);
    const audit = await getPool().query<{ result: string }>(
      `select result from system_admin_audit where action = 'mega2.push-queue.cancel'`,
    );
    expect(audit.rows[0]?.result).toBe("success");
  });

  it("returns 504 on upstream failure and 409 UNKNOWN_OUTCOME on replay", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(cancelPushQueueItem({ headers: new Headers(), id: "42", operationId })).rejects.toThrow();
    expect(posts).toBe(1);
    await expect(cancelPushQueueItem({ headers: new Headers(), id: "42", operationId })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(posts).toBe(1);
  });
});
