import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { POST as megaPost } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-ban.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const PASSWORD = "adm21-password-long-enough";
let isolated: IsolatedPostgres | undefined;

async function signUp(email: string): Promise<{ cookie: string; userId: string; sessionId: string }> {
  const response = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password: PASSWORD, name: email }),
  }));
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="))?.split(";", 1)[0];
  if (!cookie) throw new Error("sign-up issued no cookie");
  const userId = (await getPool().query<{ id: string }>(`select id from "user" where email = $1`, [email])).rows[0]!.id;
  const sessionId = (await getPool().query<{ id: string }>(`select id from "session" where user_id = $1`, [userId])).rows[0]!.id;
  return { cookie, userId, sessionId };
}

function postBan(cookie: string, userId: string, banned: boolean): Promise<Response> {
  return megaPost(new Request(`${ORIGIN}/api/mega/system-admin/users/${userId}/ban`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify({ banned, operationId: randomUUID() }),
  }), { params: Promise.resolve({ segments: ["system-admin", "users", userId, "ban"] }) });
}

describe("ADM-21 ban and unban", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-21 cleanup failed");
  }, 120_000);

  it("deletes sessions on ban, refuses the last admin, and requires a new login", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm21-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const ada = await signUp("ada@example.com");
    const bea = await signUp("bea@example.com");
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [ada.userId]);
    await getPool().query(`insert into system_admin_session (session_id, user_id) values ($1, $2)`, [ada.sessionId, ada.userId]);

    expect((await postBan(ada.cookie, "missing-user", true)).status).toBe(404);
    expect((await getPool().query(`select count(*)::int as n from "user"`)).rows[0]!.n).toBe(2);

    expect((await postBan(ada.cookie, ada.userId, true)).status).toBe(409);
    expect((await getPool().query(`select count(*)::int as n from "session" where user_id = $1`, [ada.userId])).rows[0]!.n).toBe(1);

    expect((await postBan(ada.cookie, bea.userId, true)).status).toBe(200);
    const banned = await getPool().query(
      `select banned, ban_expires, ban_reason from "user" where id = $1`,
      [bea.userId],
    );
    expect(banned.rows[0]).toMatchObject({ banned: true, ban_expires: null });
    expect((await getPool().query(`select count(*)::int as n from "session" where user_id = $1`, [bea.userId])).rows[0]!.n).toBe(0);

    expect((await postBan(ada.cookie, bea.userId, false)).status).toBe(200);
    const unbanned = await getPool().query(
      `select banned, ban_expires, ban_reason from "user" where id = $1`,
      [bea.userId],
    );
    expect(unbanned.rows[0]).toMatchObject({ banned: false, ban_expires: null, ban_reason: null });
    expect((await getPool().query(`select count(*)::int as n from "session" where user_id = $1`, [bea.userId])).rows[0]!.n).toBe(0);

    await getPool().query(`update "user" set banned = true, ban_expires = null where id = $1`, [bea.userId]);
    const login = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: "bea@example.com", password: PASSWORD }),
    }));
    expect(login.status).toBe(403);
    expect((await getPool().query(`select count(*)::int as n from "session" where user_id = $1`, [bea.userId])).rows[0]!.n).toBe(0);
  }, 180_000);
});
