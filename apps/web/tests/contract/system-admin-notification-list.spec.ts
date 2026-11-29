import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { listNotificationEventTypes } from "../../lib/adapter/mega2/notification-event-types-read";

let server: Server;
let replyStatus = 200;
let paths: string[] = [];

function handle(req: IncomingMessage, res: ServerResponse): void {
  paths.push(req.url ?? "");
  if (req.url === "/api/v1/admin/me") {
    if (replyStatus !== 200) {
      res.writeHead(replyStatus);
      res.end("denied");
      return;
    }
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
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-25 notification event types", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.MEGA2_PUBLIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.MEGA2_PUBLIC_BASE_URL;
  });

  beforeEach(() => {
    replyStatus = 200;
    paths = [];
  });

  it("renders code, category, description, and both booleans", async () => {
    const result = await listNotificationEventTypes(new Headers());
    expect(result.eventTypes).toEqual([{
      code: "issue_assigned",
      category: "issue",
      description: "Issue assigned",
      systemRequired: true,
      defaultEnabled: true,
    }]);
    expect(paths).toEqual(["/api/v1/admin/me", "/api/v1/admin/notification-event-types"]);
  });

  it("does not issue a business GET after a failed probe", async () => {
    replyStatus = 500;
    await expect(listNotificationEventTypes(new Headers())).rejects.toThrow();
    expect(paths).toEqual(["/api/v1/admin/me"]);
  });
});
