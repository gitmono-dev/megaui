// BOT-27: Contract tests for /api/mega/system-admin/bots/:id/tokens/** 2-slot rotation, no-store, and zero-plaintext audit.
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import {
  GET as megaGet,
  POST as megaPost,
} from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";
import { resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error(
    "[@megaui/web] system-admin-bot-tokens.spec.ts: a docker daemon is required.",
  );
}

const ORIGIN = "http://127.0.0.1:3000";
let isolated: IsolatedPostgres | undefined;

async function signUp(email: string, name: string) {
  const response = await getAuth().handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        email,
        password: "bot27-password-long-enough",
        name,
      }),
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
  const sessionId = (
    await getPool().query<{ id: string }>(
      `select id from "session" where user_id = $1 order by created_at desc limit 1`,
      [userId],
    )
  ).rows[0]!.id;
  return { cookie, userId, sessionId };
}

describe("BOT-27 /api/mega/system-admin/bots/:id/tokens/** rotation & zero-plaintext audit", () => {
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
    if (errors.length) throw new AggregateError(errors, "BOT-27 cleanup failed");
  }, 120_000);

  it("enforces 2-slot rotation, Cache-Control: no-store, 401/403/409, and zero plaintext/hash in audit", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot27-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const admin = await signUp("admin-bot27@example.com", "Admin27");
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [admin.userId]);
    await getPool().query(
      `insert into system_admin_session (session_id, user_id) values ($1, $2)`,
      [admin.sessionId, admin.userId],
    );
    const regular = await signUp("user-bot27@example.com", "User27");

    // Create bot first
    const botRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
        method: "POST",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          slug: "token-rot-bot",
          displayName: "Token Rotation Bot",
          allowedScopes: ["code:read"],
          allowedPathPrefixes: ["/"],
        }),
      }),
      { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
    );
    expect(botRes.status).toBe(200);
    const botId = (await botRes.json()).data.bot.id as string;

    // Unauthenticated -> 401; non-admin -> 403
    expect(
      (
        await megaGet(
          new Request(`${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens`),
          {
            params: Promise.resolve({
              segments: ["system-admin", "bots", botId, "tokens"],
            }),
          },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await megaPost(
          new Request(`${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens`, {
            method: "POST",
            headers: {
              cookie: regular.cookie,
              origin: ORIGIN,
              "content-type": "application/json",
            },
            body: JSON.stringify({ label: "unauth" }),
          }),
          {
            params: Promise.resolve({
              segments: ["system-admin", "bots", botId, "tokens"],
            }),
          },
        )
      ).status,
    ).toBe(403);

    // Issue slot 1 -> 200 + Cache-Control: no-store + one-time plaintext
    const issue1 = await megaPost(
      new Request(`${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens`, {
        method: "POST",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ label: "slot-1" }),
      }),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", botId, "tokens"],
        }),
      },
    );
    expect(issue1.status).toBe(200);
    expect(issue1.headers.get("cache-control")).toBe("no-store");
    const issued1 = (await issue1.json()).data as {
      token: { id: string; tokenPrefix: string };
      plaintextToken: string;
    };
    expect(issued1.plaintextToken.startsWith("mbot_")).toBe(true);

    // Issue slot 2 -> 200
    const issue2 = await megaPost(
      new Request(`${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens`, {
        method: "POST",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ label: "slot-2" }),
      }),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", botId, "tokens"],
        }),
      },
    );
    expect(issue2.status).toBe(200);
    expect(issue2.headers.get("cache-control")).toBe("no-store");

    // Issue slot 3 -> 409 BOT_TOKEN_LIMIT_REACHED
    const issue3 = await megaPost(
      new Request(`${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens`, {
        method: "POST",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ label: "slot-3" }),
      }),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", botId, "tokens"],
        }),
      },
    );
    expect(issue3.status).toBe(409);
    expect((await issue3.json()).error.code).toBe("BOT_TOKEN_LIMIT_REACHED");

    // GET tokens -> redacted, no plaintext or hash
    const listRes = await megaGet(
      new Request(`${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens`, {
        headers: { cookie: admin.cookie },
      }),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", botId, "tokens"],
        }),
      },
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.text();
    expect(listJson).not.toContain(issued1.plaintextToken);
    expect(listJson).not.toContain("tokenHash");

    // Revoke slot 1 -> 200 + bot.token.revoked audit
    const revRes = await megaPost(
      new Request(
        `${ORIGIN}/api/mega/system-admin/bots/${botId}/tokens/${issued1.token.id}/revoke`,
        {
          method: "POST",
          headers: { cookie: admin.cookie, origin: ORIGIN },
        },
      ),
      {
        params: Promise.resolve({
          segments: [
            "system-admin",
            "bots",
            botId,
            "tokens",
            issued1.token.id,
            "revoke",
          ],
        }),
      },
    );
    expect(revRes.status).toBe(200);
    expect((await revRes.json()).data.token.revokedAt).not.toBeNull();

    // Audit rows contain bot.token.issued & bot.token.revoked and ZERO mbot_ plaintext or tokenHash
    const tokenHashes = (
      await getPool().query<{ token_hash: string }>(
        `select token_hash from mega_bot_tokens where bot_id = $1`,
        [botId],
      )
    ).rows.map((r) => r.token_hash);

    const audits = (
      await getPool().query(
        `select action, target_ref, reason_code from system_admin_audit where action like 'bot.token.%' order by created_at asc, id asc`,
      )
    ).rows;
    expect(audits.map((r) => r.action)).toEqual([
      "bot.token.issued",
      "bot.token.issued",
      "bot.token.revoked",
    ]);
    const serializedAudits = JSON.stringify(audits);
    expect(serializedAudits).not.toContain("mbot_");
    expect(serializedAudits).not.toContain(issued1.plaintextToken);
    for (const hash of tokenHashes) {
      expect(serializedAudits).not.toContain(hash);
    }
  }, 180_000);
});
