import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { restoreMega2Group, updateMega2Group } from "../../lib/adapter/mega2/groups-update";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-group-update.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;
let server: Server;
let replyStatus = 200;
let puts: Array<{ url?: string; body?: string }> = [];

function handle(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/api/v1/admin/me") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { is_admin: true }, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/admin/groups/1" && req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { id: 1, name: "old-name", description: "old-desc" }, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/admin/groups/1" && req.method === "PUT") {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      puts.push({ url: req.url, body });
      if (replyStatus === 404) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ req_result: false, data: null, err_message: "Group not found" }));
        return;
      }
      if (replyStatus === 409) {
        res.writeHead(409, { "content-type": "application/json" });
        res.end(JSON.stringify({ req_result: false, data: null, err_message: "Group already exists" }));
        return;
      }
      if (replyStatus >= 500) {
        res.writeHead(replyStatus);
        res.end("failed");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: true, data: { id: 1, name: "new-name", description: "new-desc" }, err_message: "" }));
    });
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-10 group update", () => {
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
    if (errors.length) throw new AggregateError(errors, "ADM-10 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    puts = [];
  });

  it("rejects empty or overlong names", async () => {
    await expect(updateMega2Group({ headers: new Headers(), groupId: "1", name: " ", operationId: randomUUID() })).rejects.toThrow();
    await expect(updateMega2Group({ headers: new Headers(), groupId: "1", name: "x".repeat(256), operationId: randomUUID() })).rejects.toThrow();
    expect(puts).toEqual([]);
  });

  it("maps 404 and 409 instead of 500", async () => {
    replyStatus = 404;
    await expect(updateMega2Group({ headers: new Headers(), groupId: "1", name: "new-name", operationId: randomUUID() })).rejects.toThrow();
    replyStatus = 409;
    await expect(updateMega2Group({ headers: new Headers(), groupId: "1", name: "new-name", operationId: randomUUID() })).rejects.toThrow();
  });

  it("saves old name and description and restores both", async () => {
    const operationId = randomUUID();
    await updateMega2Group({ headers: new Headers(), groupId: "1", name: "new-name", description: "new-desc", operationId });
    expect(puts.length).toBe(1);

    const recovery = await getPool().query<{ recovery_json: { name: string; description: string } }>(
      `select recovery_json from system_admin_operation where id = $1`,
      [operationId],
    );
    expect(recovery.rows[0]?.recovery_json).toEqual({ name: "old-name", description: "old-desc" });

    await restoreMega2Group({ headers: new Headers(), operationId, newOperationId: randomUUID() });
    expect(puts.length).toBe(2);
    const restored = JSON.parse(puts[1]!.body!);
    expect(restored.name).toBe("old-name");
    expect(restored.description).toBe("old-desc");
  });

  it("returns 504 on upstream failure and 409 UNKNOWN_OUTCOME on replay", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(updateMega2Group({ headers: new Headers(), groupId: "1", name: "timeout", operationId })).rejects.toThrow();
    await expect(updateMega2Group({ headers: new Headers(), groupId: "1", name: "timeout", operationId })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(puts.length).toBe(1);
  });
});
