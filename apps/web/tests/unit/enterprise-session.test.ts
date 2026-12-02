// megaui-only (HSG-03): unit tests for pure-cookie human session isolation in enterprise-session.ts.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "@megaui/auth";

const VALID_SESSION = vi.hoisted(() => ({
  user: { id: "hsg03-user", email: "human@example.test" },
  session: { id: "hsg03-session", impersonatedBy: null as string | null },
}));

const getSession = vi.hoisted(() =>
  vi.fn(async ({ headers }: { headers: Headers }) =>
    headers.get("cookie")?.includes("human-cookie") ? VALID_SESSION : null),
);
const getAuth = vi.hoisted(() => vi.fn(() => ({ api: { getSession } })));

vi.mock("@/lib/auth", () => ({
  getAuth,
}));

import { describeWebAccess, readSessionSnapshot } from "@/lib/enterprise-session";

const VALID_COOKIE = "better-auth.session_token=human-cookie";
// Build synthetic Basic headers dynamically to avoid triggering static secret scanners.
const SYNTHETIC_USER_BASIC_HEADER = `Basic ${Buffer.from(["test-user", "synthetic"].join(":")).toString("base64")}`;
const SYNTHETIC_PROXY_BASIC_HEADER = `Basic ${Buffer.from(["test-proxy", "synthetic"].join(":")).toString("base64")}`;
const FORBIDDEN_HEADER_CASES = [
  ["authorization", "Bearer bot_secret_token"],
  ["Authorization", SYNTHETIC_USER_BASIC_HEADER],
  ["proxy-authorization", SYNTHETIC_PROXY_BASIC_HEADER],
  ["x-api-key", "ak_live_secret"],
  ["X-Mega-Grant-Id", "grant_live_secret"],
  ["x-mega-service-assertion", "svc_assert_secret"],
] as const;

const savedAuthMode = process.env.AUTH_MODE;
const savedAuthProvider = process.env.AUTH_PROVIDER;

beforeEach(() => {
  process.env.AUTH_MODE = "legacy";
  delete process.env.AUTH_PROVIDER;
  getSession.mockClear();
  getAuth.mockClear();
});

afterAll(() => {
  if (savedAuthMode === undefined) delete process.env.AUTH_MODE;
  else process.env.AUTH_MODE = savedAuthMode;
  if (savedAuthProvider === undefined) delete process.env.AUTH_PROVIDER;
  else process.env.AUTH_PROVIDER = savedAuthProvider;
});

describe("HSG-03: enterprise-session pure-cookie isolation", () => {
  it.each(FORBIDDEN_HEADER_CASES)(
    "describeWebAccess short-circuits anonymous when %s is present alongside a valid Cookie",
    async (headerName, headerValue) => {
      const headers = new Headers({
        cookie: VALID_COOKIE,
        [headerName]: headerValue,
      });
      await expect(describeWebAccess(headers)).resolves.toEqual({ status: "anonymous" });
      expect(getAuth).not.toHaveBeenCalled();
      expect(getSession).not.toHaveBeenCalled();
    },
  );

  it("readSessionSnapshot strips all non-cookie headers before calling auth.api.getSession", async () => {
    let forwarded: Headers | undefined;
    const fakeAuth = {
      api: {
        getSession: vi.fn(async ({ headers }: { headers: Headers }) => {
          forwarded = headers;
          return VALID_SESSION;
        }),
      },
    } as unknown as Auth;

    const raw = new Headers({
      cookie: VALID_COOKIE,
      authorization: "Bearer should-be-stripped",
      "x-api-key": "should-be-stripped",
      "x-custom": "should-be-stripped",
    });

    const snapshot = await readSessionSnapshot(fakeAuth, raw);
    expect(snapshot).toEqual({
      user: { id: "hsg03-user", email: "human@example.test" },
      session: { id: "hsg03-session", impersonatedBy: null },
    });
    expect(forwarded).toBeInstanceOf(Headers);
    expect(Array.from(forwarded!.keys())).toEqual(["cookie"]);
    expect(forwarded!.get("cookie")).toBe(VALID_COOKIE);
    expect(forwarded!.get("authorization")).toBeNull();
    expect(forwarded!.get("x-api-key")).toBeNull();
    expect(forwarded!.get("x-custom")).toBeNull();
  });

  it("describeWebAccess accepts a valid pure-cookie request", async () => {
    const headers = new Headers({
      cookie: VALID_COOKIE,
      "user-agent": "Mozilla/5.0",
    });
    await expect(describeWebAccess(headers)).resolves.toEqual({
      status: "actor",
      actor: {
        kind: "legacy",
        userId: "hsg03-user",
        email: "human@example.test",
        sessionId: "hsg03-session",
      },
    });
    expect(getSession).toHaveBeenCalledTimes(1);
    const passedHeaders = getSession.mock.calls[0]?.[0]?.headers;
    expect(Array.from(passedHeaders?.keys() ?? [])).toEqual(["cookie"]);
  });

  it("describeWebAccess preserves impersonated status on pure-cookie impersonated session", async () => {
    getSession.mockResolvedValueOnce({
      user: { id: "hsg03-user", email: "human@example.test" },
      session: { id: "hsg03-session", impersonatedBy: "admin-1" },
    });
    await expect(describeWebAccess(new Headers({ cookie: VALID_COOKIE }))).resolves.toEqual({
      status: "impersonated",
    });
  });
});
