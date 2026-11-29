import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";
import { restoreNotificationEventType, updateNotificationEventType } from "../../lib/adapter/mega2/notification-event-types-update";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-notification-update.spec.ts: a docker daemon is required.");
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
  if (req.url === "/api/v1/admin/notification-event-types") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      req_result: true,
      data: {
        event_types: [
          { code: "issue_assigned", category: "issue", description: "Issue assigned", system_required: true, default_enabled: true },
        ],
      },
      err_message: "",
    }));
    return;
  }
  if (req.url === "/api/v1/admin/notification-event-types/issue_assigned" && req.method === "PUT") {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      puts.push({ url: req.url, body });
      if (replyStatus >= 500) {
        res.writeHead(replyStatus, { "content-type": "application/json" });
        res.end(JSON.stringify({ req_result: false, data: null, err_message: "failed" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        req_result: true,
        data: {
          event_type: { code: "issue_assigned", category: "issue", description: "New description", system_required: false, default_enabled: false },
        },
        err_message: "",
      }));
    });
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-12 update notification event type", () => {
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
    if (errors.length) throw new AggregateError(errors, "ADM-12 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    replyStatus = 200;
    puts = [];
  });

  it("returns 404 for unknown code and does not PUT", async () => {
    await expect(updateNotificationEventType({
      headers: new Headers(),
      code: "missing",
      category: "issue",
      description: "desc",
      systemRequired: false,
      defaultEnabled: false,
      operationId: randomUUID(),
    })).rejects.toThrow();
    expect(puts).toEqual([]);
  });

  it("rejects empty category or description", async () => {
    await expect(updateNotificationEventType({
      headers: new Headers(),
      code: "issue_assigned",
      category: " ",
      description: "desc",
      systemRequired: false,
      defaultEnabled: false,
      operationId: randomUUID(),
    })).rejects.toThrow();
    expect(puts).toEqual([]);
  });

  it("saves old four fields and restores them", async () => {
    const operationId = randomUUID();
    await updateNotificationEventType({
      headers: new Headers(),
      code: "issue_assigned",
      category: "issue",
      description: "New description",
      systemRequired: false,
      defaultEnabled: false,
      operationId,
    });
    expect(puts.length).toBe(1);

    const recovery = await getPool().query<{ recovery_json: { code: string; description: string } }>(
      `select recovery_json from system_admin_operation where id = $1`,
      [operationId],
    );
    expect(recovery.rows[0]?.recovery_json.description).toBe("Issue assigned");

    await restoreNotificationEventType({ headers: new Headers(), operationId, newOperationId: randomUUID() });
    expect(puts.length).toBe(2);
    const restored = JSON.parse(puts[1]!.body!);
    expect(restored.description).toBe("Issue assigned");
    expect(restored.system_required).toBe(true);
    expect(restored.default_enabled).toBe(true);
  });

  it("returns 504 on upstream failure and 409 UNKNOWN_OUTCOME on replay", async () => {
    replyStatus = 500;
    const operationId = randomUUID();
    await expect(updateNotificationEventType({
      headers: new Headers(),
      code: "issue_assigned",
      category: "issue",
      description: "timeout",
      systemRequired: false,
      defaultEnabled: false,
      operationId,
    })).rejects.toThrow();
    expect(puts.length).toBe(1);
    await expect(updateNotificationEventType({
      headers: new Headers(),
      code: "issue_assigned",
      category: "issue",
      description: "timeout",
      systemRequired: false,
      defaultEnabled: false,
      operationId,
    })).rejects.toThrow("UNKNOWN_OUTCOME");
    expect(puts.length).toBe(1);
  });
});
