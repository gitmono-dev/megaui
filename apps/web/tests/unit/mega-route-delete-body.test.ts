// The catch-all BFF DELETE reads an optional JSON body (only when the request declares
// one) and passes a handler's raw `Response` through, like the other methods.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/adapter/handlers/register", () => ({}));
vi.mock("@/lib/enterprise-session", () => ({
  resolveWebActor: async () => ({ kind: "legacy", userId: "u-1", sessionId: "s-1" }),
}));

import { registerMegaRoute, resetMegaRouteRegistryForTests } from "@/lib/adapter/dispatch";
import { DELETE } from "@/app/api/mega/[...segments]/route";

const ORIGIN = "http://127.0.0.1:3000";
const seen: unknown[] = [];

beforeEach(() => {
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  resetMegaRouteRegistryForTests();
  seen.length = 0;
  registerMegaRoute({
    match: (method, segments) => method === "DELETE" && segments[0] === "probe",
    handle: async (context) => {
      seen.push(context.body);
      if (context.segments[1] === "raw") return new Response("raw-body", { status: 207 });
      return { ok: true };
    },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMegaRouteRegistryForTests();
});

function del(path: string, init: { body?: string; headers?: Record<string, string> } = {}) {
  const segments = path.split("/").filter(Boolean);
  return DELETE(new Request(`${ORIGIN}/api/mega/${path}`, {
    method: "DELETE",
    headers: { origin: ORIGIN, cookie: "session=1", ...(init.headers ?? {}) },
    body: init.body,
  }), { params: Promise.resolve({ segments }) });
}

describe("BFF DELETE", () => {
  it("dispatches body: undefined for a bodiless DELETE (existing callers)", async () => {
    const response = await del("probe/x");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ok: true } });
    expect(seen).toEqual([undefined]);
  });

  it("parses a declared JSON body", async () => {
    const response = await del("probe/x", {
      body: JSON.stringify({ expectedRevision: "rev-1", path: "/project" }),
      headers: { "content-type": "application/json" },
    });
    expect(response.status).toBe(200);
    expect(seen).toEqual([{ expectedRevision: "rev-1", path: "/project" }]);
  });

  it("treats an empty JSON-typed body as no body", async () => {
    await del("probe/x", { headers: { "content-type": "application/json" } });
    expect(seen).toEqual([undefined]);
  });

  it("answers 400 for a declared but malformed JSON body", async () => {
    const response = await del("probe/x", { body: "{not json", headers: { "content-type": "application/json" } });
    expect(response.status).toBe(400);
    expect(seen).toEqual([]);
  });

  it("passes a handler's raw Response through", async () => {
    const response = await del("probe/raw");
    expect(response.status).toBe(207);
    expect(await response.text()).toBe("raw-body");
  });
});
