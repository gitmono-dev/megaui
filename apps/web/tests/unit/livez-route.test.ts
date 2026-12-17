import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, HEAD } from "@/app/api/livez/route";
import { env } from "@/lib/env";
import { authMiddleware } from "@/middlewares/auth";

const { unavailable, actor } = vi.hoisted(() => ({
  unavailable: vi.fn(() => { throw new Error("database unavailable"); }),
  actor: vi.fn(async () => null),
}));
vi.mock("@megaui/database", () => ({ getDb: unavailable, getPool: unavailable }));
vi.mock("@/lib/enterprise-session", () => ({
  resolveWebSessionEntry: () => "existing",
  resolveWebActor: actor,
}));

describe("Web liveness", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it.each(["GET", "HEAD"])("answers anonymous %s without a session or database", async (method) => {
    const request = new NextRequest("http://localhost/api/livez", { method });
    expect(await authMiddleware(request)).toBeUndefined();
    const response = method === "GET" ? GET() : HEAD();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate");
    if (method === "GET") {
      expect(await response.json()).toEqual({ application: env.MEGAUI_APP_NAME, status: "alive" });
    } else {
      expect(response.body).toBeNull();
    }
    expect(actor).not.toHaveBeenCalled();
    expect(unavailable).not.toHaveBeenCalled();
  });

  it("keeps sibling paths behind the session guard", async () => {
    const response = await authMiddleware(new NextRequest("http://localhost/api/livez/private"));
    expect(response?.status).toBe(401);
  });
});
