import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { createMega2Group } from "../../lib/adapter/mega2/groups-create";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-group-create.spec.ts: a docker daemon is required.");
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
  if (req.url === "/api/v1/admin/groups" && req.method === "POST") {
    posts += 1;
    if (replyStatus === 409) {
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "Group already exists" }));
      return;
    }
    if (replyStatus >= 500) {
      res.writeHead(replyStatus);
      res.end("upstream failed");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { id: 1, name: "group" }, err_message: "" }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-22 group create", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.MEGA2_PUBLIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.MEGA2_PUBLIC_BASE_URL;
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-22 cleanup failed");
  }, 120_000);

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    posts = 0;
  });

  it("rejects empty or overlong names without calling mega2", async () => {
    await expect(createMega2Group({ headers: new Headers(), name: "   ", operationId: randomUUID() })).rejects.toThrow();
    await expect(createMega2Group({ headers: new Headers(), name: "x".repeat(256), operationId: randomUUID() })).rejects.toThrow();
    expect(posts).toBe(0);
  });

  it("maps 409 to conflict and does not create twice for one operation", async () => {
    replyStatus = 409;
    await expect(createMega2Group({ headers: new Headers(), name: "group", operationId: randomUUID() })).rejects.toThrow();
    expect(posts).toBe(1);

    replyStatus = 200;
    const operationId = randomUUID();
    await createMega2Group({ headers: new Headers(), name: "new-group", operationId });
    expect(posts).toBe(2);
    await createMega2Group({ headers: new Headers(), name: "new-group", operationId });
    expect(posts).toBe(2);
  });

  it("returns 504 on upstream failure and 409 UNKNOWN_OUTCOME on replay", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(createMega2Group({ headers: new Headers(), name: "timeout-group", operationId })).rejects.toThrow();
    expect(posts).toBe(1);

    await expect(createMega2Group({ headers: new Headers(), name: "timeout-group", operationId })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(posts).toBe(1);
  });
});
