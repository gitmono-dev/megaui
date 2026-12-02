// megaui-only (HSG-02, ADR-HSG-02): route-level unit tests driving real GET/POST
// `/api/auth/get-session` through `apps/web/app/api/auth/[...all]/route.ts`.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const RAW = vi.hoisted(() => ({
  user: { id: "human-1", name: "Human User", email: "human@example.test", image: null as string | null, banned: false },
  session: { id: "sess-1", expiresAt: new Date("2030-01-01T00:00:00Z"), impersonatedBy: null as string | null },
}));
const getSession = vi.hoisted(() =>
  vi.fn(async ({ headers }: { headers: Headers }) =>
    headers.get("cookie")?.includes("valid-human-cookie") ? RAW : null,
  ),
);
const handlerSpy = vi.hoisted(() => vi.fn(async () => new Response("unexpected", { status: 500 })));
const getAuth = vi.hoisted(() => vi.fn(() => ({ api: { getSession }, handler: handlerSpy })));
const getPool = vi.hoisted(() => vi.fn(() => ({ query: vi.fn(async () => ({ rows: [] })) })));

vi.mock("@/lib/auth", () => ({ getAuth }));
vi.mock("@megaui/database", async importOriginal => ({
  ...(await importOriginal<typeof import("@megaui/database")>()),
  getPool,
}));

import { GET, POST } from "@/app/api/auth/[...all]/route";

const MANAGED = ["AUTH_MODE", "AUTH_PROVIDER"] as const;
const saved = new Map(MANAGED.map(key => [key, process.env[key]]));

beforeEach(() => {
  for (const key of MANAGED) delete process.env[key];
  getSession.mockClear();
  handlerSpy.mockClear();
  getAuth.mockClear();
});

afterAll(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("HSG-02: /api/auth/[...all]/route GET & POST /api/auth/get-session", () => {
  const forbiddenCases: ReadonlyArray<readonly [string, string]> = [
    ["Authorization", "Bearer secret-pat-value-999"],
    ["Proxy-Authorization", "Basic c2VjcmV0LXByb3h5"],
    ["X-API-Key", "secret-api-key-999"],
    ["X-Mega-Grant-Id", "mgrant_secret_value_999"],
    ["X-Mega-Service-Assertion", "eyJsecret.assertion.value999"],
  ];

  for (const [method, handler] of [["GET", GET], ["POST", POST]] as const) {
    it(`${method} /api/auth/get-session projects a valid pure-cookie session`, async () => {
      const response = await handler(
        new Request("http://127.0.0.1:3000/api/auth/get-session", {
          method,
          headers: { cookie: "better-auth.session_token=valid-human-cookie" },
        }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({
        user: { id: "human-1", name: "Human User", banned: false },
        session: { id: "sess-1" },
      });
      expect(handlerSpy).not.toHaveBeenCalled();
    });

    it(`${method} /api/auth/get-session short-circuits to 200 null when Cookie is absent`, async () => {
      const response = await handler(
        new Request("http://127.0.0.1:3000/api/auth/get-session", { method }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toBeNull();
      expect(getSession).not.toHaveBeenCalled();
      expect(handlerSpy).not.toHaveBeenCalled();
    });

    it.each(forbiddenCases)(
      `${method} /api/auth/get-session rejects %s mixed with valid Cookie fail-closed without logging secret values`,
      async (headerName, secretValue) => {
        const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
          const response = await handler(
            new Request("http://127.0.0.1:3000/api/auth/get-session", {
              method,
              headers: {
                cookie: "better-auth.session_token=valid-human-cookie",
                [headerName]: secretValue,
              },
            }),
          );
          expect(response.status).toBe(200);
          expect(response.headers.get("cache-control")).toBe("no-store");
          expect(await response.json()).toBeNull();
          expect(getSession).not.toHaveBeenCalled();
          expect(handlerSpy).not.toHaveBeenCalled();

          const allLogs = [
            ...logSpy.mock.calls,
            ...warnSpy.mock.calls,
            ...errorSpy.mock.calls,
          ]
            .flat()
            .map(String)
            .join("\n");
          expect(allLogs).not.toContain(secretValue);
          expect(allLogs).not.toContain("valid-human-cookie");
        } finally {
          logSpy.mockRestore();
          warnSpy.mockRestore();
          errorSpy.mockRestore();
        }
      },
    );
  }
});
