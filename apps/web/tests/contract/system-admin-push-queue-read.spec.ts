import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { readPushQueue } from "../../lib/adapter/mega2/push-queue-read";

let server: Server;
let replyStatus = 200;
let requests: string[] = [];

function handle(req: IncomingMessage, res: ServerResponse): void {
  requests.push(`${req.method} ${req.url}`);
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
  if (req.url === "/api/v1/push-queue/snapshot") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { queued: 2, running: 1 }, err_message: "" }));
    return;
  }
  if (req.url === "/api/v1/push-queue/metrics") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ req_result: true, data: { rate: 10 }, err_message: "" }));
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-13 push queue read", () => {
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
    requests = [];
  });

  it("reads snapshot and metrics with exactly three GETs", async () => {
    const result = await readPushQueue(new Headers());
    expect(result.snapshot).toEqual({ queued: 2, running: 1 });
    expect(result.metrics).toEqual({ rate: 10 });
    // The probe must finish first. The two Promise.all reads may arrive in either order.
    expect(requests[0]).toBe("GET /api/v1/admin/me");
    expect(requests.slice(1).sort()).toEqual([
      "GET /api/v1/push-queue/metrics",
      "GET /api/v1/push-queue/snapshot",
    ]);
  });

  it("does not issue business GETs after a failed probe", async () => {
    replyStatus = 500;
    await expect(readPushQueue(new Headers())).rejects.toThrow();
    expect(requests).toEqual(["GET /api/v1/admin/me"]);
  });
});
