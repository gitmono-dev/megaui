import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { getGroup, getUserGroups, listGroupMembers, listGroups } from "../../lib/adapter/mega2/groups-read";

let server: Server;
let paths: Array<{ method?: string; url?: string }> = [];
let replyStatus = 200;

function success(data: unknown): string {
  return JSON.stringify({ req_result: true, data, err_message: "" });
}

function handle(req: IncomingMessage, res: ServerResponse): void {
  paths.push({ method: req.method, url: req.url });
  if (replyStatus !== 200) {
    res.writeHead(replyStatus);
    res.end("denied");
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  if (req.url === "/api/v1/admin/me") {
    res.end(success({ is_admin: true }));
    return;
  }
  if (req.url === "/api/v1/admin/groups/list") {
    res.end(`{"req_result":true,"data":{"total":2,"items":[{"id":9007199254740992,"name":"Group A"},{"id":9007199254740993,"name":"Group B"}]},"err_message":""}`);
    return;
  }
  if (req.url === "/api/v1/admin/groups/9007199254740993") {
    res.end(`{"req_result":true,"data":{"id":9007199254740993,"name":"Group B"},"err_message":""}`);
    return;
  }
  if (req.url === "/api/v1/admin/groups/9007199254740993/members/list") {
    res.end(`{"req_result":true,"data":{"total":1,"items":[{"id":1,"group_id":9007199254740993,"username":"alice"}]},"err_message":""}`);
    return;
  }
  if (req.url === "/api/v1/admin/users/alice/groups") {
    res.end(`{"req_result":true,"data":{"username":"alice","groups":[{"id":9007199254740992,"name":"Group A"}]},"err_message":""}`);
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-09 group reads", () => {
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
    paths = [];
    replyStatus = 200;
  });

  it("keeps POST list methods and distinct i64 decimal ids", async () => {
    const list = await listGroups(new Headers(), { page: 1, per_page: 100 });
    expect(list.items.map(group => group.id)).toEqual(["9007199254740992", "9007199254740993"]);
    const group = await getGroup(new Headers(), "9007199254740993");
    expect(group.id).toBe("9007199254740993");
    const members = await listGroupMembers(new Headers(), "9007199254740993", { page: 1, per_page: 100 });
    expect(members.items[0]?.group_id).toBe("9007199254740993");
    const userGroups = await getUserGroups(new Headers(), "alice");
    expect(userGroups.groups[0]?.id).toBe("9007199254740992");
    expect(paths.map(path => path.method)).toEqual(["GET", "POST", "GET", "GET", "GET", "POST", "GET", "GET"]);
  });

  it("does not issue a list after a failed probe", async () => {
    replyStatus = 500;
    await expect(listGroups(new Headers(), { page: 1, per_page: 100 })).rejects.toThrow();
    expect(paths).toEqual([{ method: "GET", url: "/api/v1/admin/me" }]);
  });
});
