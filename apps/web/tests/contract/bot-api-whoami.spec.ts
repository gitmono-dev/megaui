// BOT-36: Contract tests for GET /api/mega/bot/v1/whoami, live tightening, zero secret echo, and HSG get-session isolation.
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import { GET as authGet } from "@/app/api/auth/[...all]/route";
import { GET as whoamiGet } from "@/app/api/mega/bot/v1/whoami/route";
import { getAuth } from "@/lib/auth";
import { getBotsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-whoami.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
let isolated: IsolatedPostgres | undefined;

describe("BOT-36 GET /api/mega/bot/v1/whoami & HSG get-session isolation", () => {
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
    if (errors.length) throw new AggregateError(errors, "BOT-36 cleanup failed");
  }, 120_000);

  it("returns sanitized effective intersection with no-store, reflects tightening, rejects pure cookie, and preserves HSG get-session null", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot36-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const signUpRes = await getAuth().handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          email: "alice-bot36@example.com",
          password: "bot36-password-long-enough",
          name: "alice_bot36",
        }),
      }),
    );
    const humanCookie = signUpRes.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("better-auth.session_token="))
      ?.split(";", 1)[0];
    if (!humanCookie) throw new Error("missing human session cookie");
    const userId = (
      await getPool().query<{ id: string }>(
        `select id from "user" where email = 'alice-bot36@example.com'`,
      )
    ).rows[0]!.id;

    const domain = getBotsDomain();
    const bot = await domain.createBot(
      {
        slug: "whoami-bot",
        displayName: "Whoami Bot",
        allowedScopes: ["code:read", "cl:read", "docs:write"],
        allowedPathPrefixes: ["/apps/web", "/packages/core"],
      },
      userId,
    );
    const issuedTok = await domain.issueBotToken(bot.id, { label: "w" }, userId);
    const issuedGrant = await domain.issueBotGrant(
      {
        botId: bot.id,
        scopes: ["code:read", "cl:read", "docs:write"],
        pathPrefixes: ["/apps/web", "/packages/core"],
      },
      userId,
    );

    // 1. Pure human Cookie without Bot headers -> 401 BOT_TOKEN_INVALID
    const cookieOnlyRes = await whoamiGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/whoami`, {
        headers: { cookie: humanCookie },
      }),
    );
    expect(cookieOnlyRes.status).toBe(401);
    expect((await cookieOnlyRes.json()).error.code).toBe("BOT_TOKEN_INVALID");

    // 2. Valid dual credentials -> 200, Cache-Control: no-store, zero secret/hash echo
    const res1 = await whoamiGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/whoami`, {
        headers: {
          authorization: `Bearer ${issuedTok.plaintextToken}`,
          "x-mega-bot-grant": issuedGrant.plaintextGrant,
        },
      }),
    );
    expect(res1.status).toBe(200);
    expect(res1.headers.get("cache-control")).toBe("no-store");
    const rawText1 = await res1.text();
    expect(rawText1).not.toContain("mbot_");
    expect(rawText1).not.toContain("mgrant_");
    expect(rawText1).not.toContain("tokenHash");
    expect(rawText1).not.toContain("grantHash");

    const body1 = JSON.parse(rawText1).data;
    expect(body1.bot).toEqual({
      id: bot.id,
      slug: "whoami-bot",
      displayName: "Whoami Bot",
    });
    expect(body1.delegator).toEqual({ userId, username: "alice_bot36" });
    expect(body1.effectiveScopes).toEqual(["code:read", "cl:read", "docs:write"]);
    expect(body1.effectivePathPrefixes).toEqual(["/apps/web", "/packages/core"]);

    // 3. Admin tightens bot -> whoami reflects live intersection immediately
    await domain.updateBot(bot.id, {
      allowedScopes: ["docs:write"],
      allowedPathPrefixes: ["/apps/web/src"],
    });
    const res2 = await whoamiGet(
      new Request(`${ORIGIN}/api/mega/bot/v1/whoami`, {
        headers: {
          authorization: `Bearer ${issuedTok.plaintextToken}`,
          "x-mega-bot-grant": issuedGrant.plaintextGrant,
        },
      }),
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()).data;
    expect(body2.effectiveScopes).toEqual(["docs:write"]);
    expect(body2.effectivePathPrefixes).toEqual(["/apps/web/src"]);

    // 4. HSG isolation regression: Bot headers against /api/auth/get-session MUST yield null
    const sessionRes = await authGet(
      new Request(`${ORIGIN}/api/auth/get-session`, {
        headers: {
          cookie: humanCookie,
          authorization: `Bearer ${issuedTok.plaintextToken}`,
          "x-mega-bot-grant": issuedGrant.plaintextGrant,
        },
      }),
    );
    expect(sessionRes.status).toBe(200);
    expect(await sessionRes.json()).toBeNull();
  }, 180_000);
});
