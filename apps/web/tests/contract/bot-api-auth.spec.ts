// BOT-21: Contract tests for /api/mega/bot/v1/** dual-credential auth, cookie isolation, FSL-156 resolution, and mixed grant path split.
import { afterAll, describe, expect, it, vi } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import { getAuth } from "@/lib/auth";
import { authenticateBotRequest } from "@/lib/bot-api/auth";
import { BotApiError } from "@/lib/bot-api/errors";
import { getBotsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-auth.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
let isolated: IsolatedPostgres | undefined;

async function signUp(email: string, name: string) {
  const response = await getAuth().handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email, password: "bot21-password-long-enough", name }),
    }),
  );
  const cookie = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("better-auth.session_token="))
    ?.split(";", 1)[0];
  if (!cookie) throw new Error(`no session cookie for ${email}`);
  const userId = (
    await getPool().query<{ id: string }>(`select id from "user" where email = $1`, [email])
  ).rows[0]!.id;
  return { cookie, userId };
}

describe("BOT-21 authenticateBotRequest dual-credential & sessionless delegator resolution", () => {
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
    if (errors.length) throw new AggregateError(errors, "BOT-21 cleanup failed");
  }, 120_000);

  it("enforces dual credentials, ignores cookies without calling getSession, checks banned delegator, and splits empty path prefixes", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot21-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const alice = await signUp("alice-bot21@example.com", "alice_bot21");
    const bannedUser = await signUp("banned-bot21@example.com", "banned_bot21");

    const domain = getBotsDomain();
    const botA = await domain.createBot(
      {
        slug: "auth-bot-a",
        displayName: "Auth Bot A",
        allowedScopes: ["code:read", "docs:write"],
        allowedPathPrefixes: ["/apps/web"],
      },
      alice.userId,
    );
    const botB = await domain.createBot(
      {
        slug: "auth-bot-b",
        displayName: "Auth Bot B",
        allowedScopes: ["docs:write"],
        allowedPathPrefixes: [],
      },
      alice.userId,
    );

    const tokenA = await domain.issueBotToken(botA.id, { label: "t-a" }, alice.userId);
    const mixedGrantA = await domain.issueBotGrant(
      {
        botId: botA.id,
        scopes: ["code:read", "docs:write"],
        pathPrefixes: ["/apps/web"],
      },
      alice.userId,
    );
    const grantB = await domain.issueBotGrant(
      {
        botId: botB.id,
        scopes: ["docs:write"],
        pathPrefixes: [],
      },
      alice.userId,
    );
    const bannedGrant = await domain.issueBotGrant(
      {
        botId: botA.id,
        scopes: ["docs:write"],
        pathPrefixes: [],
      },
      bannedUser.userId,
    );

    // Spy on Better Auth getSession — authenticateBotRequest must NEVER invoke it
    const getSessionSpy = vi.spyOn(getAuth().api, "getSession");

    // 1. Missing/invalid mbot_ -> 401 BOT_TOKEN_INVALID (even if human Cookie is present!)
    await expect(
      authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/whoami`, {
          headers: {
            cookie: alice.cookie,
            "x-mega-bot-grant": mixedGrantA.plaintextGrant,
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 401, code: "BOT_TOKEN_INVALID" });

    // 2. Missing / cross-bot mgrant_ -> 401 BOT_GRANT_INVALID
    await expect(
      authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/whoami`, {
          headers: { authorization: `Bearer ${tokenA.plaintextToken}` },
        }),
      ),
    ).rejects.toMatchObject({ status: 401, code: "BOT_GRANT_INVALID" });

    await expect(
      authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/whoami`, {
          headers: {
            authorization: `Bearer ${tokenA.plaintextToken}`,
            "x-mega-bot-grant": grantB.plaintextGrant,
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 401, code: "BOT_GRANT_INVALID" });

    // 3. Valid dual credentials succeed and ignore human Cookie
    const ctx = await authenticateBotRequest(
      new Request(`${ORIGIN}/api/mega/bot/v1/code/tree`, {
        headers: {
          cookie: "better-auth.session_token=garbage",
          authorization: `Bearer ${tokenA.plaintextToken}`,
          "x-mega-bot-grant": mixedGrantA.plaintextGrant,
        },
      }),
      "code:read",
      { requirePathPrefix: true, targetPath: "/apps/web/src" },
    );
    expect(ctx.bot.id).toBe(botA.id);
    expect(ctx.delegatorUserId).toBe(alice.userId);
    expect(ctx.delegatorUsername).toBe("alice_bot21");
    expect(ctx.effectiveScopes).toEqual(["code:read", "docs:write"]);
    expect(ctx.effectivePathPrefixes).toEqual(["/apps/web"]);
    expect(getSessionSpy).not.toHaveBeenCalled();

    // 4. Missing requiredScope -> 403 BOT_SCOPE_DENIED
    await expect(
      authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/channels`, {
          headers: {
            authorization: `Bearer ${tokenA.plaintextToken}`,
            "x-mega-bot-grant": mixedGrantA.plaintextGrant,
          },
        }),
        "channels:write",
      ),
    ).rejects.toMatchObject({ status: 403, code: "BOT_SCOPE_DENIED" });

    // 5. Out-of-boundary targetPath -> 403 BOT_PATH_DENIED
    await expect(
      authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/code/tree`, {
          headers: {
            authorization: `Bearer ${tokenA.plaintextToken}`,
            "x-mega-bot-grant": mixedGrantA.plaintextGrant,
          },
        }),
        "code:read",
        { requirePathPrefix: true, targetPath: "/apps/web2/src" },
      ),
    ).rejects.toMatchObject({ status: 403, code: "BOT_PATH_DENIED" });

    // 6. Tighten botA allowedPathPrefixes to [] -> mixed grant still works for docs:write (requirePathPrefix: false),
    //    but is blocked on Mega2 routes (requirePathPrefix: true -> 403 BOT_PATH_DENIED)
    await domain.updateBot(botA.id, { allowedPathPrefixes: [] });

    const docsCtx = await authenticateBotRequest(
      new Request(`${ORIGIN}/api/mega/bot/v1/docs`, {
        headers: {
          authorization: `Bearer ${tokenA.plaintextToken}`,
          "x-mega-bot-grant": mixedGrantA.plaintextGrant,
        },
      }),
      "docs:write",
      { requirePathPrefix: false },
    );
    expect(docsCtx.effectivePathPrefixes).toEqual([]);

    await expect(
      authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/code/tree`, {
          headers: {
            authorization: `Bearer ${tokenA.plaintextToken}`,
            "x-mega-bot-grant": mixedGrantA.plaintextGrant,
          },
        }),
        "code:read",
        { requirePathPrefix: true },
      ),
    ).rejects.toMatchObject({ status: 403, code: "BOT_PATH_DENIED" });

    // 7. Banned delegator -> 403 BOT_DELEGATOR_UNAVAILABLE
    await getPool().query(`update "user" set banned = true where id = $1`, [bannedUser.userId]);
    let bannedErr: unknown;
    try {
      await authenticateBotRequest(
        new Request(`${ORIGIN}/api/mega/bot/v1/docs`, {
          headers: {
            authorization: `Bearer ${tokenA.plaintextToken}`,
            "x-mega-bot-grant": bannedGrant.plaintextGrant,
          },
        }),
        "docs:write",
      );
    } catch (err) {
      bannedErr = err;
    }
    expect(bannedErr).toBeInstanceOf(BotApiError);
    expect((bannedErr as BotApiError).status).toBe(403);
    expect((bannedErr as BotApiError).code).toBe("BOT_DELEGATOR_UNAVAILABLE");

    expect(getSessionSpy).not.toHaveBeenCalled();
  }, 180_000);
});
