// ADM-19: a successful Feishu login records the verification email and, only for an
// existing system_admin, a session credential. It never changes user.role.
import { createHash, randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { FEISHU_LOGIN_FLOW_COOKIE } from "@megaui/auth";
import {
  closeDatabaseClient,
  createFeishuLoginCodeStore,
  feishuLoginCodeHmac,
  feishuLoginEmailHmac,
  getPool,
} from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { getAuth } from "@/lib/auth";
import { recordFeishuLoginProof } from "@/lib/system-admin/login-proof";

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
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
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
