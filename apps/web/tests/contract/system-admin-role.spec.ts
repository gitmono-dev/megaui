import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { POST as megaPost } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-role.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const PASSWORD = "adm04-password-long-enough";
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

async function promote(userId: string, sessionId: string, email: string): Promise<void> {
  await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [userId]);
  await getPool().query(
    `insert into system_admin_login_proof (id, user_id, email_normalized, method) values ($1, $2, $3, 'legacy_verified')`,
    [randomUUID(), userId, email],
  );
  await getPool().query(`insert into system_admin_session (session_id, user_id) values ($1, $2)`, [sessionId, userId]);
}

function postRole(cookie: string, userId: string, role: "system_admin" | "user", operationId = randomUUID()): Promise<Response> {
  return megaPost(new Request(`${ORIGIN}/api/mega/system-admin/users/${userId}/role`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify({ role, operationId }),
  }), { params: Promise.resolve({ segments: ["system-admin", "users", userId, "role"] }) });
}

describe("ADM-04 system admin role", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-04 cleanup failed");
  }, 120_000);

  it("grants only with proof and never removes the last admin", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm04-contract-secret-at-least-32-characters",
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
    const cam = await signUp("cam@example.com");
    await promote(ada.userId, ada.sessionId, "ada@example.com");
    await promote(bea.userId, bea.sessionId, "bea@example.com");
    const before = (await getPool().query(`select count(*)::int as n from "user"`)).rows[0]!.n;

    const missing = await postRole(ada.cookie, cam.userId, "system_admin");
    expect(missing.status).toBe(404);
    expect((await getPool().query(`select count(*)::int as n from "user"`)).rows[0]!.n).toBe(before);
    expect((await getPool().query(`select role from "user" where id = $1`, [cam.userId])).rows[0]?.role).toBe("user");

    await getPool().query(
      `insert into system_admin_login_proof (id, user_id, email_normalized, method) values ($1, $2, 'cam@example.com', 'legacy_verified')`,
      [randomUUID(), cam.userId],
    );
    const grantId = randomUUID();
    expect((await postRole(ada.cookie, cam.userId, "system_admin", grantId)).status).toBe(200);
    expect((await postRole(ada.cookie, cam.userId, "system_admin", grantId)).status).toBe(200);
    expect((await postRole(ada.cookie, cam.userId, "user", grantId)).status).toBe(409);
    expect((await getPool().query(`select role from "user" where id = $1`, [cam.userId])).rows[0]?.role).toBe("system_admin");
    expect((await getPool().query(`select session_id from system_admin_session where session_id = $1`, [cam.sessionId])).rowCount).toBe(0);

    await getPool().query(`delete from system_admin_login_proof where user_id = $1`, [cam.userId]);
    expect((await postRole(ada.cookie, cam.userId, "user")).status).toBe(200);
    expect((await getPool().query(`select session_id from system_admin_session where user_id = $1`, [cam.userId])).rowCount).toBe(0);

    expect((await postRole(ada.cookie, bea.userId, "user")).status).toBe(200);
    expect((await postRole(ada.cookie, ada.userId, "user")).status).toBe(409);
    expect((await getPool().query(
      `select reason_code from system_admin_audit where result = 'rejected' and target_user_id = $1`,
      [ada.userId],
    )).rows[0]?.reason_code).toBe("LAST_SYSTEM_ADMIN");
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [bea.userId]);
    await getPool().query(
      `insert into system_admin_session (session_id, user_id) values ($1, $2) on conflict (session_id) do nothing`,
      [bea.sessionId, bea.userId],
    );
    const pair = await Promise.all([
      postRole(ada.cookie, bea.userId, "user"),
      postRole(bea.cookie, ada.userId, "user"),
    ]);
    expect(pair.map(response => response.status).sort()).toEqual([200, 403]);
    expect((await getPool().query(`select count(*)::int as n from "user" where role = 'system_admin'`)).rows[0]?.n).toBe(1);
  }, 180_000);
});
