// BOT-06: Contract tests for /api/mega/bot-grants/** human cookie BFF.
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
import { getBotsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-grants.spec.ts: a docker daemon is required.");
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
        password: "bot06-password-long-enough",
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
  return { cookie, userId };
}

describe("BOT-06 /api/mega/bot-grants/** human-only BFF", () => {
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
    if (errors.length) throw new AggregateError(errors, "BOT-06 cleanup failed");
  }, 120_000);

  it("enforces human cookie auth, lists active bots, issues no-store grant, isolates user grants, and blocks cross-user revoke", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot06-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const alice = await signUp("alice-bot06@example.com", "Alice");
    const bob = await signUp("bob-bot06@example.com", "Bob");

    const domain = getBotsDomain();
    const activeBot = await domain.createBot(
      {
        slug: "active-grant-bot",
        displayName: "Active Grant Bot",
        allowedScopes: ["code:read", "docs:write"],
        allowedPathPrefixes: ["/apps/web"],
      },
      alice.userId,
    );
    const disabledBot = await domain.createBot(
      {
        slug: "disabled-grant-bot",
        displayName: "Disabled Grant Bot",
        allowedScopes: ["docs:write"],
        allowedPathPrefixes: [],
      },
      alice.userId,
    );
    await domain.deactivateBot(disabledBot.id);

    // 1. Unauthenticated or non-cookie credential headers -> 401
    expect(
      (
        await megaGet(new Request(`${ORIGIN}/api/mega/bot-grants`), {
          params: Promise.resolve({ segments: ["bot-grants"] }),
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await megaGet(
          new Request(`${ORIGIN}/api/mega/bot-grants/bots`, {
            headers: {
              cookie: alice.cookie,
              authorization: "Bearer mbot_not_allowed",
            },
          }),
          { params: Promise.resolve({ segments: ["bot-grants", "bots"] }) },
        )
      ).status,
    ).toBe(401);

    // 2. GET /bot-grants/bots returns only active bots (sanitized)
    const botsRes = await megaGet(
      new Request(`${ORIGIN}/api/mega/bot-grants/bots`, {
        headers: { cookie: alice.cookie },
      }),
      { params: Promise.resolve({ segments: ["bot-grants", "bots"] }) },
    );
    expect(botsRes.status).toBe(200);
    const botsList = (await botsRes.json()).data.bots as Array<{ id: string }>;
    expect(botsList.map((b) => b.id)).toEqual([activeBot.id]);

    // 3. Invalid TTL (>24h or <=0) or out-of-subset scope/path -> 400
    expect(
      (
        await megaPost(
          new Request(`${ORIGIN}/api/mega/bot-grants`, {
            method: "POST",
            headers: {
              cookie: alice.cookie,
              origin: ORIGIN,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              botId: activeBot.id,
              scopes: ["docs:write"],
              ttlSeconds: 86401,
            }),
          }),
          { params: Promise.resolve({ segments: ["bot-grants"] }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await megaPost(
          new Request(`${ORIGIN}/api/mega/bot-grants`, {
            method: "POST",
            headers: {
              cookie: alice.cookie,
              origin: ORIGIN,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              botId: activeBot.id,
              scopes: ["code:read"],
              pathPrefixes: ["/packages/other"],
            }),
          }),
          { params: Promise.resolve({ segments: ["bot-grants"] }) },
        )
      ).status,
    ).toBe(400);

    // 4. POST /bot-grants issues short-lived grant with Cache-Control: no-store
    const issueRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/bot-grants`, {
        method: "POST",
        headers: {
          cookie: alice.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          botId: activeBot.id,
          label: "alice-session",
          scopes: ["code:read", "docs:write"],
          pathPrefixes: ["/apps/web"],
          ttlSeconds: 1800,
        }),
      }),
      { params: Promise.resolve({ segments: ["bot-grants"] }) },
    );
    expect(issueRes.status).toBe(200);
    expect(issueRes.headers.get("cache-control")).toBe("no-store");
    const issued = (await issueRes.json()).data as {
      grant: { id: string; userId: string };
      plaintextGrant: string;
      ttlSeconds: number;
    };
    expect(issued.plaintextGrant.startsWith("mgrant_")).toBe(true);
    expect(issued.ttlSeconds).toBe(1800);

    // 5. GET /bot-grants isolates per user & hides plaintext/hash
    const aliceListRes = await megaGet(
      new Request(`${ORIGIN}/api/mega/bot-grants`, {
        headers: { cookie: alice.cookie },
      }),
      { params: Promise.resolve({ segments: ["bot-grants"] }) },
    );
    expect(aliceListRes.status).toBe(200);
    const aliceListText = await aliceListRes.text();
    expect(aliceListText).toContain(issued.grant.id);
    expect(aliceListText).not.toContain(issued.plaintextGrant);
    expect(aliceListText).not.toContain("grantHash");

    const bobListRes = await megaGet(
      new Request(`${ORIGIN}/api/mega/bot-grants`, {
        headers: { cookie: bob.cookie },
      }),
      { params: Promise.resolve({ segments: ["bot-grants"] }) },
    );
    expect(bobListRes.status).toBe(200);
    expect((await bobListRes.json()).data.grants).toEqual([]);

    // 6. Cross-user revoke -> 403
    expect(
      (
        await megaPost(
          new Request(`${ORIGIN}/api/mega/bot-grants/${issued.grant.id}/revoke`, {
            method: "POST",
            headers: { cookie: bob.cookie, origin: ORIGIN },
          }),
          {
            params: Promise.resolve({
              segments: ["bot-grants", issued.grant.id, "revoke"],
            }),
          },
        )
      ).status,
    ).toBe(403);

    // 7. Owner revoke -> 200
    const revRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/bot-grants/${issued.grant.id}/revoke`, {
        method: "POST",
        headers: { cookie: alice.cookie, origin: ORIGIN },
      }),
      {
        params: Promise.resolve({
          segments: ["bot-grants", issued.grant.id, "revoke"],
        }),
      },
    );
    expect(revRes.status).toBe(200);
    expect((await revRes.json()).data.grant.revokedAt).not.toBeNull();
  }, 180_000);
});
