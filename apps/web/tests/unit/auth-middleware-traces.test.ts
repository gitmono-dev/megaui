// Guests may open the Traces pages; every other workspace page and API stays closed.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveWebActor = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/lib/enterprise-session", () => ({
  resolveWebActor,
  resolveWebSessionEntry: () => "existing",
}));

import { GET as getBotTraces } from "@/app/api/mega/bot/v1/traces/[...path]/route";
import { authMiddleware } from "@/middlewares/auth";

const ORIGIN = "http://127.0.0.1:3000";

function open(path: string, method = "GET") {
  return authMiddleware(new NextRequest(ORIGIN + path, { method }));
}

beforeEach(() => resolveWebActor.mockClear());

const publicPages = ["en", "zh-CN"].flatMap((locale) =>
  [
    "traces",
    "traces/",
    "traces/streams/st1",
    "traces/streams/st1/sessions/s1",
    "sessions/old",
    "sessions/old?streamId=st1",
    "sessions/fallback%3A1234?streamId=st1",
    "images",
    "images/",
    "images?repo=genedna%2Fmega2&tab=tags",
  ].map((page) => `/${locale}/workspace/${page}`),
);

describe("guest access to the Traces pages", () => {
  it.each(publicPages)("allows GET and HEAD %s", async (path) => {
    expect(await open(path)).toBeUndefined();
    expect(await open(path, "HEAD")).toBeUndefined();
    expect(resolveWebActor).not.toHaveBeenCalled();
  });

  it.each(publicPages)("redirects other methods of %s to sign-in", async (path) => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const response = await open(path, method);
      expect(response?.status, method).toBe(302);
      expect(new URL(response!.headers.get("location")!).pathname, method).toMatch(/\/signin$/);
    }
  });

  it.each([
    "",
    "/code",
    "/docs",
    "/issues",
    "/cls",
    "/inbox",
    "/settings",
    "/admin",
    "/tracesx",
    "/traces-admin",
    "/sessionsx",
    "/sessions/old/extra",
    "/imagesx",
    "/images/extra",
    "/images/../code",
    "/images/%2e%2e/settings",
    "/code/traces",
    "/traces/../code",
    "/traces/%2e%2e/settings",
  ])("keeps /en/workspace%s closed", async (path) => {
    for (const method of ["GET", "HEAD", "POST"]) {
      const response = await open("/en/workspace" + path, method);
      expect(response?.status, method).toBe(302);
      expect(new URL(response!.headers.get("location")!).pathname, method).toBe("/en/signin");
    }
  });

  it.each([
    "/workspace/traces",
    "/fr/workspace/traces",
    "/x/en/workspace/traces",
    "/workspace/images",
    "/fr/workspace/images",
  ])(
    "does not match %s",
    async (path) => {
      expect((await open(path))?.status).toBe(302);
    },
  );

  it("keeps the other APIs closed", async () => {
    expect((await open("/api/notifications"))?.status).toBe(401);
    expect((await open("/api/workspace/traces"))?.status).toBe(401);
  });

  it("keeps the bot traces route closed without a bot token", async () => {
    const upstream = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", upstream);
    try {
      for (const headers of [
        new Headers(),
        new Headers({ cookie: "better-auth.session_token=synthetic" }),
      ]) {
        const response = await getBotTraces(
          new Request(ORIGIN + "/api/mega/bot/v1/traces/capabilities", { headers }),
          { params: Promise.resolve({ path: ["capabilities"] }) },
        );
        expect(response.status).toBe(401);
      }
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
