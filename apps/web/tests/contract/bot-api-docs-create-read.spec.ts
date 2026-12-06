// BOT-11: Contract tests for POST /api/mega/bot/v1/docs (single-txn create + grant resource binding) and GET / DELETE /api/mega/bot/v1/docs/[id].
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import { POST as botDocsPost } from "@/app/api/mega/bot/v1/docs/route";
import {
  DELETE as botDocDelete,
  GET as botDocGet,
} from "@/app/api/mega/bot/v1/docs/[id]/route";
import { getAuth } from "@/lib/auth";
import { getBotsDomain, getDocsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-docs-create-read.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";

function makeDocBody(text: string): string {
  return JSON.stringify({
    root: {
      type: "root",
      version: 1,
      children: [
        {
          type: "mega-block",
          blockId: "bot11blk0001",
          variant: "text",
          version: 1,
          children: [{ type: "text", text, version: 1 }],
        },
      ],
    },
  });
}

describe("BOT-11 POST /api/mega/bot/v1/docs & GET/DELETE /api/mega/bot/v1/docs/[id]", () => {
  let isolated: IsolatedPostgres | undefined;

  afterAll(async () => {
    const errors: unknown[] = [];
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
    if (errors.length) throw new AggregateError(errors, "BOT-11 cleanup failed");
  }, 120_000);

  it("creates doc & binds grant resource in one txn, reads version columns & actorBotId, rejects unauthorized/missing-scope with 403 and DELETE with 405", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot11-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    await getAuth().handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          email: "alice-bot11@example.com",
          password: "bot11-password-long-enough",
          name: "alice_bot11",
        }),
      }),
    );
    const userId = (
      await getPool().query<{ id: string }>(
        `select id from "user" where email = 'alice-bot11@example.com'`,
      )
    ).rows[0]!.id;

    const botsDomain = getBotsDomain();
    const bot = await botsDomain.createBot(
      {
        slug: "docs-writer-bot",
        displayName: "Docs Writer",
        allowedScopes: ["docs:write", "code:read"],
        allowedPathPrefixes: ["/apps/web"],
      },
      userId,
    );
    const tok = await botsDomain.issueBotToken(bot.id, {}, userId);
    // Pure docs:write grant with EMPTY pathPrefixes succeeds!
    const docsGrant = await botsDomain.issueBotGrant(
      { botId: bot.id, scopes: ["docs:write"], pathPrefixes: [] },
      userId,
    );
    const otherDocsGrant = await botsDomain.issueBotGrant(
      { botId: bot.id, scopes: ["docs:write"], pathPrefixes: [] },
      userId,
    );
    const codeOnlyGrant = await botsDomain.issueBotGrant(
      { botId: bot.id, scopes: ["code:read"], pathPrefixes: ["/apps/web"] },
      userId,
    );

    const docsHeaders = {
      authorization: `Bearer ${tok.plaintextToken}`,
      "x-mega-bot-grant": docsGrant.plaintextGrant,
      "content-type": "application/json",
    };

    // 1. POST /docs creates doc + registers grant resource atomically and returns 201
    const createRes = await botDocsPost(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs`, {
        method: "POST",
        headers: docsHeaders,
        body: JSON.stringify({
          title: "Bot Authored Spec",
          body: makeDocBody("authored by bot"),
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("cache-control")).toBe("no-store");
    const created = (await createRes.json()).data;
    expect(created.id).toMatch(/^doc_/);
    expect(created.bodyRevision).toBe(1);
    expect(created.botWriteEpoch).toBe(1);
    expect(created.actorBotId).toBe(bot.id);

    // Verify grant resource row exists in PG
    const bound = await getPool().query(
      `select resource_id from mega_bot_grant_resources where grant_id = $1 and resource_type = 'doc'`,
      [docsGrant.grant.id],
    );
    expect(bound.rows.map((r) => r.resource_id)).toEqual([created.id]);

    // 2. GET /docs/[id] with same grant returns 200 with body, bodyRevision, botWriteEpoch, actorBotId
    const readRes = await botDocGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs/${created.id}`, { headers: docsHeaders }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(readRes.status).toBe(200);
    const fetched = (await readRes.json()).data;
    expect(fetched.id).toBe(created.id);
    expect(fetched.body).toContain("authored by bot");
    expect(fetched.bodyRevision).toBe(1);
    expect(fetched.botWriteEpoch).toBe(1);
    expect(fetched.actorBotId).toBe(bot.id);

    // 3. Another grant (not owning this doc in mega_bot_grant_resources) gets 403
    const otherGrantRead = await botDocGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs/${created.id}`, {
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": otherDocsGrant.plaintextGrant,
        },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(otherGrantRead.status).toBe(403);

    // 4. Unbound human-created doc also returns 403
    const humanDoc = await getDocsDomain().docs.createDoc(
      { title: "Private Human Doc", body: makeDocBody("human only") },
      userId,
    );
    const humanRead = await botDocGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs/${humanDoc.id}`, { headers: docsHeaders }),
      { params: Promise.resolve({ id: humanDoc.id }) },
    );
    expect(humanRead.status).toBe(403);

    // 5. Missing docs:write scope on POST and GET returns 403 BOT_SCOPE_DENIED
    const noScopePost = await botDocsPost(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": codeOnlyGrant.plaintextGrant,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Blocked" }),
      }),
    );
    expect(noScopePost.status).toBe(403);
    expect((await noScopePost.json()).error.code).toBe("BOT_SCOPE_DENIED");

    const noScopeGet = await botDocGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs/${created.id}`, {
        headers: {
          authorization: `Bearer ${tok.plaintextToken}`,
          "x-mega-bot-grant": codeOnlyGrant.plaintextGrant,
        },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(noScopeGet.status).toBe(403);
    expect((await noScopeGet.json()).error.code).toBe("BOT_SCOPE_DENIED");

    // 6. DELETE /docs/[id] returns 405
    const delRes = await botDocDelete();
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get("allow")).toContain("GET");
  }, 180_000);
});
