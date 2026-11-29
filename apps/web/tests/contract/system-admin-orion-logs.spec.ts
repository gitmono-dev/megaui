import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ userId: "u-1", sessionId: "s-1", kind: "feishu" }),
}));

import { followOrionLogsForSystemAdmin } from "../../lib/adapter/orion-admin-logs";

let server: Server;
let paths: string[] = [];
let afterValues: Array<string | undefined> = [];

function handle(req: IncomingMessage, res: ServerResponse): void {
  paths.push(req.url ?? "");
  afterValues.push(new URL(req.url ?? "/", "http://localhost").searchParams.get("after") ?? undefined);
  if (req.url?.startsWith("/v1/attempts/attempt-1/logs")) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    res.write("data: hello\n\n");
    res.end();
    return;
  }
  res.writeHead(404);
  res.end("missing");
}

describe("ADM-28 follow Orion logs", () => {
  beforeAll(async () => {
    server = createServer(handle);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    process.env.ORION2_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ORION2_JWT_HMAC_SECRET = "orion2-test-secret-at-least-32-characters";
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    delete process.env.ORION2_BASE_URL;
    delete process.env.ORION2_JWT_HMAC_SECRET;
  });

  beforeEach(() => {
    paths = [];
    afterValues = [];
  });

  it("returns 503 when Orion is not configured", async () => {
    delete process.env.ORION2_BASE_URL;
    await expect(followOrionLogsForSystemAdmin({ headers: new Headers(), attemptId: "attempt-1" })).rejects.toThrow();
  });

  it("forwards after and streams logs with log.read", async () => {
    process.env.ORION2_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await followOrionLogsForSystemAdmin({ headers: new Headers(), attemptId: "attempt-1", after: "42" });
    expect(response.status).toBe(200);
    expect(afterValues).toEqual(["42"]);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
  });
});
