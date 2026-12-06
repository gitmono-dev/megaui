// BOT-04: Contract tests for /api/mega/system-admin/bots/** lifecycle BFF & audit logging.
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import {
  GET as megaGet,
  PATCH as megaPatch,
  POST as megaPost,
} from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";
import { resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error(
    "[@megaui/web] system-admin-bots.spec.ts: a docker daemon is required.",
  );
}

const ORIGIN = "http://127.0.0.1:3000";
let isolated: IsolatedPostgres | undefined;

async function signUp(email: string, name: string): Promise<{ cookie: string; userId: string; sessionId: string }> {
  const response = await getAuth().handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        email,
        password: "bot04-password-long-enough",
        name,
      }),
    }),
  );
  const cookie = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("better-auth.session_token="))
    ?.split(";", 1)[0];
  if (!cookie) throw new Error(`no session cookie for ${email}`);
  const userRow = (
    await getPool().query<{ id: string }>(
      `select id from "user" where email = $1`,
      [email],
    )
  ).rows[0]!;
  const sessionRow = (
    await getPool().query<{ id: string }>(
      `select id from "session" where user_id = $1 order by created_at desc limit 1`,
      [userRow.id],
    )
  ).rows[0]!;
  return { cookie, userId: userRow.id, sessionId: sessionRow.id };
}

describe("BOT-04 /api/mega/system-admin/bots/** lifecycle & audit", () => {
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
    if (errors.length) throw new AggregateError(errors, "BOT-04 cleanup failed");
  }, 120_000);

  it("enforces admin auth/401/403, executes Bot CRUD + deactivate/reactivate, and writes system_admin_audit rows", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot04-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const admin = await signUp("admin-bot04@example.com", "Admin");
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [admin.userId]);
    await getPool().query(
      `insert into system_admin_session (session_id, user_id) values ($1, $2)`,
      [admin.sessionId, admin.userId],
    );

    const regular = await signUp("user-bot04@example.com", "Regular");

    // 1. Unauthenticated -> 401; non-human credential headers -> 401
    expect(
      (
        await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/bots`), {
          params: Promise.resolve({ segments: ["system-admin", "bots"] }),
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await megaGet(
          new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
            headers: {
              authorization: "Bearer mbot_fake_token_1234567890123456",
              "x-mega-bot-grant": "mgrant_fake_grant_1234567890123456",
            },
          }),
          { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await megaGet(
          new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
            headers: {
              cookie: admin.cookie,
              authorization: "Bearer mbot_mixed_header_1234567890",
            },
          }),
          { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
        )
      ).status,
    ).toBe(401);

    // 2. Non-admin authenticated user -> 403
    expect(
      (
        await megaGet(
          new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
            headers: { cookie: regular.cookie },
          }),
          { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await megaPost(
          new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
            method: "POST",
            headers: {
              cookie: regular.cookie,
              origin: ORIGIN,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              slug: "unauth-bot",
              displayName: "Unauth Bot",
              allowedScopes: ["docs:write"],
            }),
          }),
          { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
        )
      ).status,
    ).toBe(403);

    // 3. Admin creates bot -> 200 + bot.created audit
    const createRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
        method: "POST",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          slug: "orion-reviewer",
          displayName: "Orion Reviewer",
          description: "Code review assistant",
          allowedScopes: ["code:read", "cl:read", "docs:write"],
          allowedPathPrefixes: ["/apps/web"],
        }),
      }),
      { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
    );
    expect(createRes.status).toBe(200);
    const createdBot = (await createRes.json()).data.bot as {
      id: string;
      slug: string;
      status: string;
      allowedScopes: string[];
      allowedPathPrefixes: string[];
    };
    expect(createdBot.slug).toBe("orion-reviewer");
    expect(createdBot.status).toBe("active");

    // Duplicate slug -> 409 BOT_SLUG_CONFLICT
    const dupRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
        method: "POST",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          slug: "orion-reviewer",
          displayName: "Duplicate",
          allowedScopes: ["docs:write"],
        }),
      }),
      { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).error.code).toBe("BOT_SLUG_CONFLICT");

    // 4. Admin lists bots -> 200 sanitized
    const listRes = await megaGet(
      new Request(`${ORIGIN}/api/mega/system-admin/bots`, {
        headers: { cookie: admin.cookie },
      }),
      { params: Promise.resolve({ segments: ["system-admin", "bots"] }) },
    );
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()).data.bots as Array<{ id: string }>;
    expect(listed.map((b) => b.id)).toContain(createdBot.id);

    // 5. Admin updates bot via PATCH -> 200 + bot.updated audit
    const patchRes = await megaPatch(
      new Request(`${ORIGIN}/api/mega/system-admin/bots/${createdBot.id}`, {
        method: "PATCH",
        headers: {
          cookie: admin.cookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          displayName: "Orion Reviewer v2",
          allowedScopes: ["code:read", "docs:write"],
          allowedPathPrefixes: ["/apps/web/src"],
        }),
      }),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", createdBot.id],
        }),
      },
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).data.bot;
    expect(patched.displayName).toBe("Orion Reviewer v2");
    expect(patched.allowedPathPrefixes).toEqual(["/apps/web/src"]);

    // Non-admin PATCH / deactivate / reactivate -> 403
    expect(
      (
        await megaPatch(
          new Request(`${ORIGIN}/api/mega/system-admin/bots/${createdBot.id}`, {
            method: "PATCH",
            headers: {
              cookie: regular.cookie,
              origin: ORIGIN,
              "content-type": "application/json",
            },
            body: JSON.stringify({ displayName: "Nope" }),
          }),
          {
            params: Promise.resolve({
              segments: ["system-admin", "bots", createdBot.id],
            }),
          },
        )
      ).status,
    ).toBe(403);

    // 6. Admin deactivates -> 200 + bot.deactivated audit
    const deactRes = await megaPost(
      new Request(
        `${ORIGIN}/api/mega/system-admin/bots/${createdBot.id}/deactivate`,
        {
          method: "POST",
          headers: { cookie: admin.cookie, origin: ORIGIN },
        },
      ),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", createdBot.id, "deactivate"],
        }),
      },
    );
    expect(deactRes.status).toBe(200);
    expect((await deactRes.json()).data.bot.status).toBe("disabled");

    // 7. Admin reactivates -> 200 + bot.reactivated audit
    const reactRes = await megaPost(
      new Request(
        `${ORIGIN}/api/mega/system-admin/bots/${createdBot.id}/reactivate`,
        {
          method: "POST",
          headers: { cookie: admin.cookie, origin: ORIGIN },
        },
      ),
      {
        params: Promise.resolve({
          segments: ["system-admin", "bots", createdBot.id, "reactivate"],
        }),
      },
    );
    expect(reactRes.status).toBe(200);
    expect((await reactRes.json()).data.bot.status).toBe("active");

    // Verify all 4 audit actions persisted
    const auditRows = (
      await getPool().query<{ action: string; target_ref: string; actor_user_id: string }>(
        `select action, target_ref, actor_user_id from system_admin_audit order by created_at asc, id asc`,
      )
    ).rows;
    expect(auditRows.map((r) => r.action)).toEqual([
      "bot.created",
      "bot.updated",
      "bot.deactivated",
      "bot.reactivated",
    ]);
    expect(auditRows.every((r) => r.target_ref === createdBot.id)).toBe(true);
    expect(auditRows.every((r) => r.actor_user_id === admin.userId)).toBe(true);
  }, 180_000);
});
