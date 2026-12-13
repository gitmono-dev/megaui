// ADM-19: a successful Feishu login records the verification email and, only for an
// existing system_admin, a session credential. It never changes user.role.
import { createHash, randomBytes } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const sentVerificationUrls: string[] = [];
vi.mock("@megaui/email", () => ({
  createEmailSender: () => ({
    withOverride() { return this; },
    sendVerificationEmail: async (_to: string, params: { verificationUrl: string }) => {
      sentVerificationUrls.push(params.verificationUrl);
      return { success: true };
    },
    sendResetPasswordEmail: async () => ({ success: true }),
  }),
}));

import { FEISHU_LOGIN_FLOW_COOKIE } from "@megaui/auth";
import {
  closeDatabaseClient,
  createFeishuLoginCodeStore,
  feishuLoginCodeHmac,
  feishuLoginEmailHmac,
  getPool,
} from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { POST as megaPost } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";
import { recordFeishuLoginProof, recordOAuthSessionProof } from "@/lib/system-admin/login-proof";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-login-proof.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const KEY_TEXT = randomBytes(32).toString("base64url");
const KEY = Buffer.from(KEY_TEXT, "base64url");
const APP_ID = "cli_adm19";
const CODE = "A2B3C4D5";
const OPEN_ID = "ou_adm19_alice";
const EMAIL = "alice@example.com";
const MANAGED = [
  "AUTH_MODE", "AUTH_PROVIDER", "DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "APP_BASE_URL",
  "BETTER_AUTH_TRUSTED_ORIGINS", "EMAIL_PROVIDER", "EMAIL_DEFAULT_FROM", "MEGAUI_APP_NAME",
  "FEISHU_APP_ID", "FEISHU_APP_SECRET", "ENTERPRISE_OTP_HMAC_KEY", "FEISHU_PROVIDER", "NODE_ENV",
] as const;
const saved = new Map(MANAGED.map(key => [key, process.env[key]]));

function writeEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
let isolated: IsolatedPostgres | undefined;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function activeCode(email: string, flow: string): Promise<void> {
  const store = createFeishuLoginCodeStore(getPool());
  const emailHmac = feishuLoginEmailHmac(KEY, email);
  await getPool().query("update feishu_login_codes set created_at = created_at - interval '1 hour'");
  const reserved = await store.reserve({ flowHash: sha256Hex(flow), emailHmac });
  if (reserved.kind !== "reserved") throw new Error(`reserve: ${reserved.kind}`);
  const activated = await store.activate({
    id: reserved.id,
    emailHmac,
    email,
    openId: OPEN_ID,
    displayName: "Alice",
    codeHmac: feishuLoginCodeHmac(KEY, reserved.id, CODE),
  });
  if (activated.kind !== "active") throw new Error(`activate: ${activated.kind}`);
}

async function verify(flow: string): Promise<Response> {
  return getAuth().handler(new Request(`${ORIGIN}/api/auth/feishu-login/verify`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      cookie: `${FEISHU_LOGIN_FLOW_COOKIE}=${flow}`,
    },
    body: JSON.stringify({ code: CODE }),
  }));
}

async function proofs(): Promise<Array<{ user_id: string; email_normalized: string; method: string }>> {
  const result = await getPool().query(
    `select user_id, email_normalized, method from system_admin_login_proof order by created_at, id`,
  );
  return result.rows;
}

async function roleOf(userId: string): Promise<string | null> {
  const result = await getPool().query<{ role: string | null }>(`select role from "user" where id = $1`, [userId]);
  return result.rows[0]?.role ?? null;
}

describe("ADM-19 Feishu login proof", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    for (const [key, value] of saved) writeEnv(key, value);
    if (errors.length) throw new AggregateError(errors, "ADM-19 cleanup failed");
  }, 120_000);

  it("records the verification email and a credential only for an existing system admin", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "enterprise",
      AUTH_PROVIDER: "feishu",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm19-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      FEISHU_APP_ID: APP_ID,
      FEISHU_APP_SECRET: "adm19-app-secret",
      ENTERPRISE_OTP_HMAC_KEY: KEY_TEXT,
    });
    delete process.env.FEISHU_PROVIDER;

    const firstFlow = randomBytes(32).toString("base64url");
    await activeCode(EMAIL, firstFlow);
    const first = await verify(firstFlow);
    expect(first.status).toBe(200);
    const userId = (await getPool().query<{ id: string }>(`select id from "user"`)).rows[0]!.id;
    expect(await roleOf(userId)).toBe("user");
    expect(await proofs()).toEqual([{ user_id: userId, email_normalized: EMAIL, method: "feishu" }]);
    expect((await getPool().query(`select session_id from system_admin_session`)).rowCount).toBe(0);

    const secondFlow = randomBytes(32).toString("base64url");
    await activeCode(EMAIL, secondFlow);
    expect((await verify(secondFlow)).status).toBe(200);
    expect(await roleOf(userId)).toBe("user");
    expect(await proofs()).toHaveLength(2);

    await getPool().query(`update "user" set email = 'other@example.com' where id = $1`, [userId]);
    const mismatchFlow = randomBytes(32).toString("base64url");
    await activeCode(EMAIL, mismatchFlow);
    expect((await verify(mismatchFlow)).status).toBe(200);
    expect(await proofs()).toEqual([]);
    expect(await roleOf(userId)).toBe("user");

    await getPool().query(`update "user" set email = $2, role = 'system_admin' where id = $1`, [userId, EMAIL]);
    const adminFlow = randomBytes(32).toString("base64url");
    await activeCode(EMAIL, adminFlow);
    const admin = await verify(adminFlow);
    expect(admin.status).toBe(200);
    expect(await roleOf(userId)).toBe("system_admin");
    const credential = await getPool().query<{ session_id: string }>(
      `select session_id from system_admin_session`,
    );
    expect(credential.rowCount).toBe(1);

    const impersonated = credential.rows[0]!.session_id;
    await getPool().query(`update "session" set impersonated_by = $2 where id = $1`, [impersonated, userId]);
    const before = (await proofs()).length;
    await recordFeishuLoginProof({ userId, sessionId: impersonated, email: EMAIL });
    expect(await proofs()).toHaveLength(before);

    await getPool().query(`
      create or replace function adm19_block_credential() returns trigger language plpgsql as $$
      begin
        raise exception 'credential blocked';
      end $$;
      create trigger adm19_block_credential before insert on system_admin_session
      for each row execute function adm19_block_credential();
    `);
    const sessionsBefore = (await getPool().query(`select id from "session"`)).rowCount;
    const blockedFlow = randomBytes(32).toString("base64url");
    await activeCode(EMAIL, blockedFlow);
    const blocked = await verify(blockedFlow);
    expect(blocked.status).toBe(503);
    expect((await getPool().query(`select id from "session"`)).rowCount).toBe(sessionsBefore);
    expect(await roleOf(userId)).toBe("system_admin");
  }, 180_000);
});

describe("ADM-35 legacy and Google session credentials", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    for (const [key, value] of saved) writeEnv(key, value);
    if (errors.length) throw new AggregateError(errors, "ADM-35 cleanup failed");
  }, 120_000);

  it("issues a credential only when the user is already a system admin", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm35-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;
    sentVerificationUrls.length = 0;

    const signedUp = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: EMAIL, password: "adm35-password-long-enough", name: "Ada" }),
    }));
    expect(signedUp.status).toBe(200);
    const cookie = signedUp.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="))?.split(";", 1)[0];
    if (!cookie) throw new Error("sign-up issued no session cookie");
    const userId = (await getPool().query<{ id: string }>(`select id from "user"`)).rows[0]!.id;
    const oldSession = (await getPool().query<{ id: string }>(`select id from "session" where user_id = $1`, [userId])).rows[0]!.id;

    const request = async (email?: string) => megaPost(new Request(`${ORIGIN}/api/mega/system-admin/verify-email/request`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(email === undefined ? {} : { email }),
    }), { params: Promise.resolve({ segments: ["system-admin", "verify-email", "request"] }) });

    expect((await request("other@example.com")).status).toBe(403);
    expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(409);
    const token = new URL(sentVerificationUrls[0]!).searchParams.get("token");
    if (!token) throw new Error("verification email had no token");

    const consume = () => megaPost(new Request(`${ORIGIN}/api/mega/system-admin/verify-email/consume`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ token }),
    }), { params: Promise.resolve({ segments: ["system-admin", "verify-email", "consume"] }) });
    expect((await consume()).status).toBe(200);
    expect((await consume()).status).not.toBe(200);
    const proofs = await getPool().query<{ method: string }>(
      `select method from system_admin_login_proof where user_id = $1`,
      [userId],
    );
    expect(proofs.rows).toEqual([{ method: "legacy_verified" }]);
    expect((await getPool().query(`select session_id from system_admin_session`)).rowCount).toBe(0);
    expect((await getPool().query(`select id from "session" where id = $1`, [oldSession])).rowCount).toBe(1);

    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [userId]);
    expect((await getPool().query(`select session_id from system_admin_session where session_id = $1`, [oldSession])).rowCount).toBe(0);

    await getPool().query(`delete from system_admin_email_token where user_id = $1`, [userId]);
    sentVerificationUrls.length = 0;
    expect((await request()).status).toBe(200);
    const adminToken = new URL(sentVerificationUrls.at(-1)!).searchParams.get("token");
    if (!adminToken) throw new Error("second verification email had no token");
    const issued = await megaPost(new Request(`${ORIGIN}/api/mega/system-admin/verify-email/consume`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ token: adminToken }),
    }), { params: Promise.resolve({ segments: ["system-admin", "verify-email", "consume"] }) });
    expect(issued.status).toBe(200);
    const body = await issued.json() as { data: { sessionId: string } };
    const credential = await getPool().query<{ session_id: string }>(`select session_id from system_admin_session`);
    expect(credential.rows.map(row => row.session_id)).toEqual([body.data.sessionId]);
    expect(credential.rows[0]!.session_id).not.toBe(oldSession);

    const googleSession = randomBytes(16).toString("hex");
    await getPool().query(
      `insert into account (id, account_id, provider_id, user_id, created_at, updated_at)
       values ('acct-google', 'google-subject', 'google', $1, now(), now())`,
      [userId],
    );
    await getPool().query(
      `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
       values ($1, now() + interval '1 hour', 'google-token', now(), now(), $2)`,
      [googleSession, userId],
    );
    await getPool().query(`update "user" set email_verified = true where id = $1`, [userId]);
    await recordOAuthSessionProof({ id: googleSession, userId });
    expect((await getPool().query(
      `select method from system_admin_login_proof where user_id = $1 and method = 'oauth_verified'`,
      [userId],
    )).rowCount).toBe(1);
    expect((await getPool().query(`select session_id from system_admin_session where session_id = $1`, [googleSession])).rowCount).toBe(1);

    const githubSession = randomBytes(16).toString("hex");
    await getPool().query(
      `insert into account (id, account_id, provider_id, user_id, created_at, updated_at)
       values ('acct-github', 'github-subject', 'github', $1, now(), now())`,
      [userId],
    );
    await getPool().query(
      `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
       values ($1, now() + interval '1 hour', 'github-token', now(), now(), $2)`,
      [githubSession, userId],
    );
    const oauthProofs = (await getPool().query(`select id from system_admin_login_proof where method = 'oauth_verified'`)).rowCount;
    await recordOAuthSessionProof({ id: githubSession, userId });
    expect((await getPool().query(`select id from system_admin_login_proof where method = 'oauth_verified'`)).rowCount).toBe(oauthProofs);
    expect((await getPool().query(`select session_id from system_admin_session where session_id = $1`, [githubSession])).rowCount).toBe(0);
  }, 180_000);
});
