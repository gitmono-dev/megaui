import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { MegaForbiddenError } from "@megaui/engine";

const actor = vi.hoisted(() => ({ kind: "feishu" as "legacy" | "feishu" }));
vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: actor.kind }),
}));

import { readCodeAdmins } from "../../lib/adapter/mega2/code-gate";
import { CodeAdminApiUnavailableError, Mega2CodeAdminUnavailableError } from "../../lib/adapter/mega2/code-gate";

let server: Server;
let baseUrl = "";
let paths: string[] = [];
let reply: { status: number; isAdmin?: boolean; malformed?: boolean } = { status: 200, isAdmin: true };

function handle(req: IncomingMessage, res: ServerResponse): void {
  paths.push(req.url ?? "");
  if (req.url === "/api/v1/admin/me") {
    if (reply.status !== 200) {
      res.writeHead(reply.status);
      res.end("denied");
      return;
    }
    if (reply.malformed) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("not-json");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { is_admin: reply.isAdmin }, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/admin/list") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { admins: ["fs_u-1"] }, err_message: "" }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-08 code admins", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.MEGA2_PUBLIC_BASE_URL = baseUrl;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.MEGA2_PUBLIC_BASE_URL;
  });

  beforeEach(() => {
    actor.kind = "feishu";
    reply = { status: 200, isAdmin: true };
    paths = [];
  });

  it("returns 403 after exactly one negative probe", async () => {
    reply.isAdmin = false;
    await expect(readCodeAdmins(new Headers({ cookie: "session=abc" }))).rejects.toBeInstanceOf(MegaForbiddenError);
    expect(paths).toEqual(["/api/v1/admin/me"]);
  });

  it("returns unavailable on probe failure and does not list", async () => {
    reply = { status: 500 };
    await expect(readCodeAdmins(new Headers())).rejects.toBeInstanceOf(CodeAdminApiUnavailableError);
    expect(paths).toEqual(["/api/v1/admin/me"]);
  });

  it("does exactly two GETs and returns the admins strings", async () => {
    const result = await readCodeAdmins(new Headers({ cookie: "session=abc" }));
    expect(result).toEqual({ admins: ["fs_u-1"] });
    expect(paths).toEqual(["/api/v1/admin/me", "/api/v1/admin/list"]);
  });

  it("refuses a legacy session without calling mega2", async () => {
    actor.kind = "legacy";
    await expect(readCodeAdmins(new Headers())).rejects.toBeInstanceOf(Mega2CodeAdminUnavailableError);
    expect(paths).toEqual([]);
  });
});
