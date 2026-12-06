// BOT-08: Contract tests for /api/mega/bot/v1/code/[...path] 8 allowlisted routes, header stripping, 503 unconfigured, write 403, and path boundary.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import {
  GET as codeGet,
  POST as codePost,
} from "@/app/api/mega/bot/v1/code/[...path]/route";
import { getAuth } from "@/lib/auth";
import { getBotsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-code.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const ASSERTION_SECRET = "bot08-test-shared-hmac-secret-at-least-32-bytes";

interface CapturedUpstream {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

describe("BOT-08 /api/mega/bot/v1/code/[...path] proxy & 8-route allowlist", () => {
  let isolated: IsolatedPostgres | undefined;
  let mockMega2: ReturnType<typeof createServer> | undefined;
  let mockMega2Url = "";
  let captured: CapturedUpstream[] = [];
  let nextUpstreamStatus = 200;

  beforeAll(async () => {
    mockMega2 = createServer((req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        captured.push({
          method: req.method ?? "GET",
          url: req.url ?? "",
          headers: { ...req.headers },
          body: Buffer.concat(chunks).toString("utf8"),
        });
        res.writeHead(nextUpstreamStatus, { "content-type": "application/json" });
        res.end(JSON.stringify({ upstreamOk: nextUpstreamStatus === 200, url: req.url }));
      });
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
    if (errors.length) throw new AggregateError(errors, "BOT-08 cleanup failed");
  }, 120_000);

  it("proxies all 8 code:read routes with header stripping, enforces 503/403 boundaries, and passes through upstream 404", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot08-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      MEGA2_PUBLIC_BASE_URL: mockMega2Url,
      MEGA2_BOT_ASSERTION_SECRET: ASSERTION_SECRET,
      MEGA2_BOT_ASSERTION_KID: "k08",
    });
    delete process.env.AUTH_PROVIDER;

    await getAuth().handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          email: "alice-bot08@example.com",
          password: "bot08-password-long-enough",
          name: "alice_bot08",
        }),
      }),
    );
    const userId = (
      await getPool().query<{ id: string }>(
        `select id from "user" where email = 'alice-bot08@example.com'`,
      )
    ).rows[0]!.id;

    const domain = getBotsDomain();
    const bot = await domain.createBot(
      {
        slug: "code-reader-bot",
        displayName: "Code Reader",
        allowedScopes: ["code:read", "docs:write"],
        allowedPathPrefixes: ["/apps/web"],
      },
      userId,
    );
    const tok = await domain.issueBotToken(bot.id, {}, userId);
    const grant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["code:read", "docs:write"], pathPrefixes: ["/apps/web"] },
      userId,
    );
    const docsOnlyGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["docs:write"], pathPrefixes: [] },
      userId,
    );

    const authHeaders = {
      cookie: "better-auth.session_token=should-be-stripped",
      authorization: `Bearer ${tok.plaintextToken}`,
      "x-mega-bot-grant": grant.plaintextGrant,
      "x-mega-service-assertion": "forged-client-assertion",
    };

    // 1. All 7 GET routes + 1 POST route succeed and strip client sensitive headers
    const getRoutes: string[][] = [
      ["latest-commit"],
      ["tree", "commit-info"],
      ["blame"],
      ["tree", "content-hash"],
      ["tree", "dir-hash"],
      ["tree"],
      ["blob"],
    ];

    for (const segs of getRoutes) {
      captured = [];
      const res = await codeGet(
        new Request(
          `${ORIGIN}/api/mega/bot/v1/code/${segs.join("/")}?path=${encodeURIComponent("/apps/web/page.tsx")}`,
          { headers: authHeaders },
        ),
        { params: Promise.resolve({ path: segs }) },
      );
      expect(res.status).toBe(200);
      expect(captured).toHaveLength(1);
      expect(captured[0]!.url).toContain(`/api/v1/${segs.join("/")}`);
      expect(captured[0]!.headers.cookie).toBeUndefined();
      expect(captured[0]!.headers.authorization).toBeUndefined();
      expect(captured[0]!.headers["x-mega-bot-grant"]).toBeUndefined();
      const assertion = String(captured[0]!.headers["x-mega-service-assertion"] ?? "");
      expect(assertion.split(".")).toHaveLength(3);
      expect(assertion).not.toBe("forged-client-assertion");
      const payload = JSON.parse(
        Buffer.from(assertion.split(".")[1]!, "base64url").toString("utf8"),
      );
      expect(payload.scopes).toEqual(["code:read"]);
      expect(payload.path_prefixes).toEqual(["/apps/web"]);
    }

    // POST /edit/diff-preview
    captured = [];
    const diffRes = await codePost(
      new Request(`${ORIGIN}/api/mega/bot/v1/code/edit/diff-preview`, {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({ path: "/apps/web/index.ts", content: "hello" }),
      }),
      { params: Promise.resolve({ path: ["edit", "diff-preview"] }) },
    );
    expect(diffRes.status).toBe(200);
    expect(captured[0]!.url).toBe("/api/v1/edit/diff-preview");

    // 2. Non-allowlisted write routes & traversal rejected with 403 BOT_ROUTE_FORBIDDEN BEFORE hitting mega2
    captured = [];
    for (const badPath of [
      ["create-entry"],
      ["delete-entry"],
      ["move-entry"],
      ["edit", "save"],
      ["path", "provision"],
      ["tree", "..", "secret"],
    ]) {
      const r = await codePost(
        new Request(`${ORIGIN}/api/mega/bot/v1/code/${badPath.join("/")}`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ path: "/apps/web/a.ts" }),
        }),
        { params: Promise.resolve({ path: badPath }) },
      );
      expect(r.status).toBe(403);
      expect((await r.json()).error.code).toBe("BOT_ROUTE_FORBIDDEN");
    }
    expect(captured).toHaveLength(0);

    // 3. Target path outside /apps/web -> 403 BOT_PATH_DENIED
    const badPrefixRes = await codeGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/code/blob?path=%2Fapps%2Fweb2%2Fsecret.ts`, {
        headers: authHeaders,
      }),
      { params: Promise.resolve({ path: ["blob"] }) },
    );
    expect(badPrefixRes.status).toBe(403);
    expect((await badPrefixRes.json()).error.code).toBe("BOT_PATH_DENIED");
    expect(captured).toHaveLength(0);

    // 4. Missing code:read scope -> 403 BOT_SCOPE_DENIED
    const noScopeRes = await codeGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/code/tree?path=%2Fapps%2Fweb`, {
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": docsOnlyGrant.plaintextGrant,
        },
      }),
      { params: Promise.resolve({ path: ["tree"] }) },
    );
    expect(noScopeRes.status).toBe(403);
    expect((await noScopeRes.json()).error.code).toBe("BOT_SCOPE_DENIED");

    // 5. Upstream 404 is passed through verbatim
    nextUpstreamStatus = 404;
    const notFoundRes = await codeGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/code/blob?path=%2Fapps%2Fweb%2Fmissing.ts`, {
        headers: authHeaders,
      }),
      { params: Promise.resolve({ path: ["blob"] }) },
    );
    expect(notFoundRes.status).toBe(404);
    nextUpstreamStatus = 200;

    // 6. Unconfigured MEGA2_BOT_ASSERTION_SECRET -> 503 BOT_UPSTREAM_UNCONFIGURED
    delete process.env.MEGA2_BOT_ASSERTION_SECRET;
    const unconfRes = await codeGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/code/tree?path=%2Fapps%2Fweb`, {
        headers: authHeaders,
      }),
      { params: Promise.resolve({ path: ["tree"] }) },
    );
    expect(unconfRes.status).toBe(503);
    expect((await unconfRes.json()).error.code).toBe("BOT_UPSTREAM_UNCONFIGURED");
  }, 180_000);
});
