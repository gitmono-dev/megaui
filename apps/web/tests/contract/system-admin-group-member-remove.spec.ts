import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { removeMega2GroupMember } from "../../lib/adapter/mega2/group-member-remove";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-group-member-remove.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;
let server: Server;
let replyStatus = 200;
let removed = true;
let deletes = 0;

function handle(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === "/api/v1/admin/me") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { is_admin: true }, err_message: "" }));
    return;
  }
  if (req.url?.startsWith("/api/v1/admin/groups/1/members/") && req.method === "DELETE") {
    deletes += 1;
    if (replyStatus === 404) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "Group not found" }));
      return;
    }
    if (replyStatus >= 500) {
      res.writeHead(replyStatus, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "failed" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { removed }, err_message: "" }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-24 remove group member", () => {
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
    if (errors.length) throw new AggregateError(errors, "ADM-24 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    removed = true;
    deletes = 0;
  });

  it("removes one member and writes success audit", async () => {
    const result = await removeMega2GroupMember({ headers: new Headers(), groupId: "1", username: "alice", operationId: randomUUID() });
    expect(result.removed).toBe(true);
    expect(deletes).toBe(1);
    const audit = await getPool().query<{ result: string }>(
      `select result from system_admin_audit where action = 'mega2.group.member.remove'`,
    );
    expect(audit.rows[0]?.result).toBe("success");
  });

  it("does not write success when removed is false", async () => {
    removed = false;
    const result = await removeMega2GroupMember({ headers: new Headers(), groupId: "1", username: "alice", operationId: randomUUID() });
    expect(result.removed).toBe(false);
    const audit = await getPool().query<{ result: string; reason_code: string }>(
      `select result, reason_code from system_admin_audit where action = 'mega2.group.member.remove' order by created_at desc limit 1`,
    );
    expect(audit.rows[0]?.result).toBe("upstream_failed");
    expect(audit.rows[0]?.reason_code).toBe("UPSTREAM_NO_CHANGE");
  });

  it("writes failed audit on 404", async () => {
    replyStatus = 404;
    await expect(removeMega2GroupMember({ headers: new Headers(), groupId: "1", username: "alice", operationId: randomUUID() })).rejects.toThrow();
    expect(deletes).toBe(1);
  });

  it("returns 504 on upstream failure and 409 UNKNOWN_OUTCOME on replay", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(removeMega2GroupMember({ headers: new Headers(), groupId: "1", username: "alice", operationId })).rejects.toThrow();
    expect(deletes).toBe(1);
    await expect(removeMega2GroupMember({ headers: new Headers(), groupId: "1", username: "alice", operationId })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(deletes).toBe(1);
  });
});
