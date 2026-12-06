// BOT-22: Contract tests for /api/mega/bot/v1/cls/[...path] 8 cl:read + 3 cl:collab_write routes, status 403, forbidden routes, and scope checks.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import {
  GET as clGet,
  POST as clPost,
} from "@/app/api/mega/bot/v1/cls/[...path]/route";
import { getAuth } from "@/lib/auth";
import { getBotsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-cls.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const ASSERTION_SECRET = "bot22-test-shared-hmac-secret-at-least-32-bytes";

interface CapturedUpstream {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

describe("BOT-22 /api/mega/bot/v1/cls/[...path] CL read & 3 collab_write routes", () => {
  let isolated: IsolatedPostgres | undefined;
  let mockMega2: ReturnType<typeof createServer> | undefined;
  let mockMega2Url = "";
  let captured: CapturedUpstream[] = [];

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
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ req_result: true, url: req.url }));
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
    if (errors.length) throw new AggregateError(errors, "BOT-22 cleanup failed");
  }, 120_000);

  it("allows 8 cl:read & 3 cl:collab_write routes, rejects closed/merged, forbidden/removed routes, and missing scopes", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot22-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      MEGA2_PUBLIC_BASE_URL: mockMega2Url,
      MEGA2_BOT_ASSERTION_SECRET: ASSERTION_SECRET,
      MEGA2_BOT_ASSERTION_KID: "k22",
    });
    delete process.env.AUTH_PROVIDER;

    await getAuth().handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          email: "alice-bot22@example.com",
          password: "bot22-password-long-enough",
          name: "alice_bot22",
        }),
      }),
    );
    const userId = (
      await getPool().query<{ id: string }>(
        `select id from "user" where email = 'alice-bot22@example.com'`,
      )
    ).rows[0]!.id;

    const domain = getBotsDomain();
    const bot = await domain.createBot(
      {
        slug: "cl-collab-bot",
        displayName: "CL Collab Bot",
        allowedScopes: ["cl:read", "cl:collab_write"],
        allowedPathPrefixes: ["/apps/web"],
      },
      userId,
    );
    const tok = await domain.issueBotToken(bot.id, {}, userId);
    const fullGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["cl:read", "cl:collab_write"], pathPrefixes: ["/apps/web"] },
      userId,
    );
    const readOnlyGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["cl:read"], pathPrefixes: ["/apps/web"] },
      userId,
    );
    const writeOnlyGrant = await domain.issueBotGrant(
      { botId: bot.id, scopes: ["cl:collab_write"], pathPrefixes: ["/apps/web"] },
      userId,
    );

    const fullHeaders = {
      authorization: `Bearer ${tok.plaintextToken}`,
      "x-mega-bot-grant": fullGrant.plaintextGrant,
      "content-type": "application/json",
    };

    // 1. All 8 cl:read routes (6 GET + 2 POST)
    const getReadRoutes: string[][] = [
      ["cl-101", "detail"],
      ["cl-101", "merge-box"],
      ["cl-101", "mui-tree"],
      ["cl-101", "files-list"],
      ["cl-101", "update-status"],
      ["cl-101", "commits"],
    ];
    for (const segs of getReadRoutes) {
      captured = [];
      const res = await clGet(
        new Request(`${ORIGIN}/api/mega/bot/v1/cls/${segs.join("/")}`, { headers: fullHeaders }),
        { params: Promise.resolve({ path: segs }) },
      );
      expect(res.status).toBe(200);
      expect(captured).toHaveLength(1);
      expect(captured[0]!.url).toBe(`/api/v1/cl/${segs.join("/")}`);
    }

    for (const segs of [["list"], ["cl-101", "files-changed"]]) {
      captured = [];
      const res = await clPost(
        new Request(`${ORIGIN}/api/mega/bot/v1/cls/${segs.join("/")}`, {
          method: "POST",
          headers: fullHeaders,
          body: JSON.stringify({ pagination: { page: 1, per_page: 20 } }),
        }),
        { params: Promise.resolve({ path: segs }) },
      );
      expect(res.status).toBe(200);
      expect(captured).toHaveLength(1);
      expect(captured[0]!.url).toBe(`/api/v1/cl/${segs.join("/")}`);
    }

    // 2. All 3 cl:collab_write routes (comment, title, status -> draft & open)
    for (const [segs, body] of [
      [["cl-101", "comment"], { content: "LGTM with minor nit" }],
      [["cl-101", "title"], { content: "feat: refine bot proxy" }],
      [["cl-101", "status"], { status: "draft" }],
      [["cl-101", "status"], { status: "open" }],
    ] as const) {
      captured = [];
      const res = await clPost(
        new Request(`${ORIGIN}/api/mega/bot/v1/cls/${segs.join("/")}`, {
          method: "POST",
          headers: fullHeaders,
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ path: [...segs] }) },
      );
      expect(res.status).toBe(200);
      expect(captured).toHaveLength(1);
      expect(captured[0]!.url).toBe(`/api/v1/cl/${segs.join("/")}`);
    }

    // 3. status -> closed / merged rejected with 403 BOT_CL_STATUS_FORBIDDEN before hitting mega2
    captured = [];
    for (const forbiddenStatus of ["closed", "merged", "CLOSED", "Merged"]) {
      const res = await clPost(
        new Request(`${ORIGIN}/api/mega/bot/v1/cls/cl-101/status`, {
          method: "POST",
          headers: fullHeaders,
          body: JSON.stringify({ status: forbiddenStatus }),
        }),
        { params: Promise.resolve({ path: ["cl-101", "status"] }) },
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("BOT_CL_STATUS_FORBIDDEN");
    }
    expect(captured).toHaveLength(0);

    // 4. Hard-forbidden routes & DEFER-BOT-04 removed routes rejected with 403 BOT_ROUTE_FORBIDDEN
    const forbiddenPaths: string[][] = [
      ["cl-101", "merge"],
      ["cl-101", "close"],
      ["cl-101", "reopen"],
      ["cl-101", "update-branch"],
      ["cl-101", "checks", "ci"],
      ["create"],
      ["cl-101", "labels"],
      ["cl-101", "assignees"],
      ["cl-101", "reviewers"],
      ["cl-101", "code_review"],
    ];
    for (const segs of forbiddenPaths) {
      const res = await clPost(
        new Request(`${ORIGIN}/api/mega/bot/v1/cls/${segs.join("/")}`, {
          method: "POST",
          headers: fullHeaders,
          body: JSON.stringify({}),
        }),
        { params: Promise.resolve({ path: segs }) },
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("BOT_ROUTE_FORBIDDEN");
    }
    expect(captured).toHaveLength(0);

    // 5. Scope enforcement: read-only grant cannot comment; write-only grant cannot read detail
    const deniedWrite = await clPost(
      new Request(`${ORIGIN}/api/mega/bot/v1/cls/cl-101/comment`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": readOnlyGrant.plaintextGrant,
          "content-type": "application/json",
        },
        body: JSON.stringify({ content: "blocked" }),
      }),
      { params: Promise.resolve({ path: ["cl-101", "comment"] }) },
    );
    expect(deniedWrite.status).toBe(403);
    expect((await deniedWrite.json()).error.code).toBe("BOT_SCOPE_DENIED");

    const deniedRead = await clGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/cls/cl-101/detail`, {
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": writeOnlyGrant.plaintextGrant,
        },
      }),
      { params: Promise.resolve({ path: ["cl-101", "detail"] }) },
    );
    expect(deniedRead.status).toBe(403);
    expect((await deniedRead.json()).error.code).toBe("BOT_SCOPE_DENIED");
    expect(captured).toHaveLength(0);
  }, 180_000);
});
