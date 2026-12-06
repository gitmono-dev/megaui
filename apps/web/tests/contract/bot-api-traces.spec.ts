// BOT-09: Contract tests for /api/mega/bot/v1/traces/[...path] 9 GET routes, non-GET 405, opaque 404 passthrough, empty path 403, and zero transcript logging.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import {
  DELETE as tracesDelete,
  GET as tracesGet,
  PATCH as tracesPatch,
  POST as tracesPost,
  PUT as tracesPut,
} from "@/app/api/mega/bot/v1/traces/[...path]/route";
import { getAuth } from "@/lib/auth";
import { getBotsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-traces.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const ASSERTION_SECRET = "bot09-test-shared-hmac-secret-at-least-32-bytes";
const TRANSCRIPT_SENTINEL = "SENSITIVE_TRANSCRIPT_BODY_SHOULD_NEVER_BE_LOGGED_987654321";

describe("BOT-09 /api/mega/bot/v1/traces/[...path] 9 read-only traces routes", () => {
  let isolated: IsolatedPostgres | undefined;
  let mockMega2: ReturnType<typeof createServer> | undefined;
  let mockMega2Url = "";
  let capturedUrls: string[] = [];
  let nextStatus = 200;
  let nextBody: unknown = null;

  beforeAll(async () => {
    mockMega2 = createServer((req: IncomingMessage, res: ServerResponse) => {
      capturedUrls.push(req.url ?? "");
      res.writeHead(nextStatus, { "content-type": "application/json" });
      if (nextBody !== null) {
        res.end(JSON.stringify(nextBody));
      } else {
        res.end(
          JSON.stringify({
            ok: true,
            url: req.url,
            transcript: req.url?.endsWith("/transcript") ? TRANSCRIPT_SENTINEL : undefined,
          }),
        );
      }
    });
    await new Promise<void>((resolve) => mockMega2!.listen(0, "127.0.0.1", () => resolve()));
    const addr = mockMega2.address();
    if (!addr || typeof addr === "string") throw new Error("failed to bind mock mega2");
    mockMega2Url = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    const errors: unknown[] = [];
    if (mockMega2) {
      await new Promise<void>((resolve) => mockMega2!.close(() => resolve()));
    }
    for (const end of [
      () => resetEngineDomainsForTests(),
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
    ]) {
      try {
        await end();
      } catch (error) {
        errors.push(error);
      }
    }
    delete process.env.MEGA2_BOT_ASSERTION_SECRET;
    delete process.env.MEGA2_BOT_ASSERTION_KID;
    delete process.env.MEGA2_PUBLIC_BASE_URL;
    if (errors.length) throw new AggregateError(errors, "BOT-09 cleanup failed");
  }, 120_000);

  it("allows all 9 traces GET routes, rejects non-GET with 405, preserves opaque 404, enforces scope/path, and never logs transcripts", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot09-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      MEGA2_PUBLIC_BASE_URL: mockMega2Url,
      MEGA2_BOT_ASSERTION_SECRET: ASSERTION_SECRET,
      MEGA2_BOT_ASSERTION_KID: "k09",
    });
    delete process.env.AUTH_PROVIDER;

    await getAuth().handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          email: "alice-bot09@example.com",
          password: "bot09-password-long-enough",
          name: "alice_bot09",
        }),
      }),
    );
    const userId = (
      await getPool().query<{ id: string }>(
        `select id from "user" where email = 'alice-bot09@example.com'`,
      )
    ).rows[0]!.id;

    const domain = getBotsDomain();
    const bot = await domain.createBot(
      {
        slug: "traces-reader-bot",
        displayName: "Traces Reader",
        allowedScopes: ["traces:read", "docs:write"],
        allowedPathPrefixes: ["/apps/web"],
      },
      userId,
    );
    const tok = await domain.issueBotToken(bot.id, {}, userId);
    const validGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["traces:read"], pathPrefixes: ["/apps/web"] },
      userId,
    );
    const noScopeGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["docs:write"], pathPrefixes: [] },
      userId,
    );
    const emptyPathGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["traces:read", "docs:write"], pathPrefixes: ["/apps/web"] },
      userId,
    );

    const authHeaders = {
      authorization: `Bearer ${tok.plaintextToken}`,
      "x-mega-bot-grant": validGrant.plaintextGrant,
    };

    // 1. All non-GET methods return 405
    for (const handler of [tracesPost, tracesPut, tracesPatch, tracesDelete]) {
      const r = await handler();
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toBe("GET");
    }

    // 2. All 9 read-only GET routes succeed + metadata-only log never leaks transcript
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const allNineRoutes: string[][] = [
      ["capabilities"],
      ["targets", "resolve"],
      ["targets", "t-1", "streams"],
      ["streams", "s-1", "search"],
      ["streams", "s-1", "sessions"],
      ["streams", "s-1", "sessions", "sess-1"],
      ["streams", "s-1", "sessions", "sess-1", "checkpoints"],
      ["streams", "s-1", "sessions", "sess-1", "checkpoints", "cp-1"],
      ["streams", "s-1", "sessions", "sess-1", "checkpoints", "cp-1", "transcript"],
    ];

    try {
      for (const segs of allNineRoutes) {
        capturedUrls = [];
        const res = await tracesGet(
          new Request(`${ORIGIN}/api/mega/bot/v1/traces/${segs.join("/")}`, {
            headers: authHeaders,
          }),
          { params: Promise.resolve({ path: segs }) },
        );
        expect(res.status).toBe(200);
        expect(capturedUrls).toEqual([`/api/v1/traces/${segs.join("/")}`]);
        const body = await res.json();
        if (segs[segs.length - 1] === "transcript") {
          expect(body.transcript).toBe(TRANSCRIPT_SENTINEL);
        }
      }

      // Verify zero transcript content in any log call, while metadata is recorded
      const allLogs = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errSpy.mock.calls,
      ]
        .flat()
        .map((arg) => String(arg))
        .join("\n");
      expect(allLogs).toContain(bot.id);
      expect(allLogs).toContain(validGrant.grant.id);
      expect(allLogs).toContain("/traces/streams/{stream_id}/sessions/{session_id}/checkpoints/{checkpoint_id}/transcript");
      expect(allLogs).not.toContain(TRANSCRIPT_SENTINEL);
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }

    // 3. Non-allowlisted path -> 403 BOT_ROUTE_FORBIDDEN before hitting mega2
    capturedUrls = [];
    const badRoute = await tracesGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/traces/ingest`, { headers: authHeaders }),
      { params: Promise.resolve({ path: ["ingest"] }) },
    );
    expect(badRoute.status).toBe(403);
    expect((await badRoute.json()).error.code).toBe("BOT_ROUTE_FORBIDDEN");
    expect(capturedUrls).toHaveLength(0);

    // 4. Missing traces:read scope -> 403 BOT_SCOPE_DENIED
    const noScopeRes = await tracesGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/traces/capabilities`, {
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": noScopeGrant.plaintextGrant,
        },
      }),
      { params: Promise.resolve({ path: ["capabilities"] }) },
    );
    expect(noScopeRes.status).toBe(403);
    expect((await noScopeRes.json()).error.code).toBe("BOT_SCOPE_DENIED");

    // 5. Upstream opaque 404 passed through verbatim without extra wording
    nextStatus = 404;
    nextBody = { error: "not found" };
    const opaque404 = await tracesGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/traces/streams/s-hidden/sessions/sess-x`, {
        headers: authHeaders,
      }),
      { params: Promise.resolve({ path: ["streams", "s-hidden", "sessions", "sess-x"] }) },
    );
    expect(opaque404.status).toBe(404);
    expect(await opaque404.json()).toEqual({ error: "not found" });
    nextStatus = 200;
    nextBody = null;

    // 6. Empty effectivePathPrefixes (after admin narrows bot allowedPathPrefixes away from /apps/web) -> 403 BOT_PATH_DENIED
    await domain.updateBot(bot.id, { allowedPathPrefixes: ["/other/repo"] });
    const emptyPathRes = await tracesGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/traces/capabilities`, {
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": emptyPathGrant.plaintextGrant,
        },
      }),
      { params: Promise.resolve({ path: ["capabilities"] }) },
    );
    expect(emptyPathRes.status).toBe(403);
    expect((await emptyPathRes.json()).error.code).toBe("BOT_PATH_DENIED");
  }, 180_000);
});
