import { randomBytes } from "node:crypto";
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

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { GET as megaGet, POST as megaPost } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";
import { applySystemAdminBootstrapSeal } from "@/lib/system-admin/bootstrap-seal";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-deploy-and-invite.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const MANAGED = [
  "AUTH_MODE", "AUTH_PROVIDER", "DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "APP_BASE_URL",
  "BETTER_AUTH_TRUSTED_ORIGINS", "EMAIL_PROVIDER", "EMAIL_DEFAULT_FROM", "MEGAUI_APP_NAME",
  "MEGAUI_SYSTEM_ADMIN_EMAILS", "NODE_ENV",
] as const;
const saved = new Map(MANAGED.map((key) => [key, process.env[key]]));

function restoreEnv(): void {
  const env = process.env as Record<string, string | undefined>;
  for (const [key, value] of saved) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
}

function sessionCookieOf(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("better-auth.session_token="))
    ?.split(";", 1)[0];
  if (!cookie) throw new Error("Expected Better Auth session cookie");
  return cookie;
}

describe("Req #8: Deploy admin auto-grant without email & additional admin email activation", () => {
  let isolated: IsolatedPostgres | undefined;

  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    restoreEnv();
    if (errors.length) throw new AggregateError(errors, "deploy-and-invite cleanup failed");
  }, 120_000);

  it("auto-grants deploy admin email without sending activation mail and requires email activation for invited admins", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();

    const deployEmail = "deploy-admin@example.com";
    const peerEmail = "peer@example.com";
    const outsiderEmail = "outsider@example.com";

    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: `secret-${randomBytes(24).toString("hex")}`,
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      MEGAUI_SYSTEM_ADMIN_EMAILS: deployEmail,
    });
    delete process.env.AUTH_PROVIDER;
    sentVerificationUrls.length = 0;

    await applySystemAdminBootstrapSeal(getPool(), deployEmail);

    // 1. Deploy admin signs up -> immediately promoted to system_admin with zero emails sent.
    const deploySignUp = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: deployEmail, password: "deploy-password-long-enough", name: "Deploy Admin" }),
    }));
    expect(deploySignUp.status).toBe(200);
    const deployCookie = sessionCookieOf(deploySignUp);
    expect(sentVerificationUrls).toHaveLength(0);

    const deployRole = await getPool().query<{ role: string | null }>(
      `select role from "user" where email = $1`,
      [deployEmail],
    );
    expect(deployRole.rows[0]?.role).toBe("system_admin");

    const deployMe = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`, {
      headers: { cookie: deployCookie, origin: ORIGIN },
    }), { params: Promise.resolve({ segments: ["system-admin", "me"] }) });
    expect(deployMe.status).toBe(200);
    expect((await deployMe.json() as { data: { systemAdmin: boolean } }).data.systemAdmin).toBe(true);

    // Subsequent sign-in retains system_admin session credentials without email activation.
    const deploySignIn = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: deployEmail, password: "deploy-password-long-enough" }),
    }));
    expect(deploySignIn.status).toBe(200);
    const deployCookie2 = sessionCookieOf(deploySignIn);
    expect(sentVerificationUrls).toHaveLength(0);

    const deployMe2 = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`, {
      headers: { cookie: deployCookie2, origin: ORIGIN },
    }), { params: Promise.resolve({ segments: ["system-admin", "me"] }) });
    expect((await deployMe2.json() as { data: { systemAdmin: boolean } }).data.systemAdmin).toBe(true);

    // 2. Peer & outsider sign up -> normal users, not admins.
    const peerSignUp = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: peerEmail, password: "peer-password-long-enough", name: "Peer User" }),
    }));
    expect(peerSignUp.status).toBe(200);
    const peerCookie = sessionCookieOf(peerSignUp);

    const outsiderSignUp = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: outsiderEmail, password: "outsider-password-long-enough", name: "Outsider" }),
    }));
    expect(outsiderSignUp.status).toBe(200);
    const outsiderCookie = sessionCookieOf(outsiderSignUp);

    const peerMeBefore = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`, {
      headers: { cookie: peerCookie, origin: ORIGIN },
    }), { params: Promise.resolve({ segments: ["system-admin", "me"] }) });
    expect((await peerMeBefore.json() as { data: { systemAdmin: boolean } }).data.systemAdmin).toBe(false);

    // 3. Deploy admin sends invite email to peer -> peer stays role='user' until activation link is consumed.
    const inviteRes = await megaPost(new Request(`${ORIGIN}/api/mega/system-admin/admins/invite`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: deployCookie2, origin: ORIGIN },
      body: JSON.stringify({ email: peerEmail }),
    }), { params: Promise.resolve({ segments: ["system-admin", "admins", "invite"] }) });
    expect(inviteRes.status).toBe(200);
    expect(sentVerificationUrls).toHaveLength(1);
    const inviteUrl = new URL(sentVerificationUrls[0]!);
    expect(inviteUrl.pathname).toBe("/system-admin/verify-email");
    const token = inviteUrl.searchParams.get("token");
    expect(token).toBeTruthy();

    const peerRoleBefore = await getPool().query<{ role: string | null }>(
      `select role from "user" where email = $1`,
      [peerEmail],
    );
    expect(peerRoleBefore.rows[0]?.role).toBe("user");

    // 4. Outsider cannot consume peer's admin_grant token (403, token stays unconsumed).
    const outsiderConsume = await megaPost(new Request(`${ORIGIN}/api/mega/system-admin/verify-email/consume`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: outsiderCookie, origin: ORIGIN },
      body: JSON.stringify({ token }),
    }), { params: Promise.resolve({ segments: ["system-admin", "verify-email", "consume"] }) });
    expect(outsiderConsume.status).toBe(403);

    // 5. Peer consumes the token -> role becomes system_admin & active session gets credential.
    const peerConsume = await megaPost(new Request(`${ORIGIN}/api/mega/system-admin/verify-email/consume`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: peerCookie, origin: ORIGIN },
      body: JSON.stringify({ token }),
    }), { params: Promise.resolve({ segments: ["system-admin", "verify-email", "consume"] }) });
    expect(peerConsume.status).toBe(200);

    const peerRoleAfter = await getPool().query<{ role: string | null }>(
      `select role from "user" where email = $1`,
      [peerEmail],
    );
    expect(peerRoleAfter.rows[0]?.role).toBe("system_admin");

    const peerMeAfter = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`, {
      headers: { cookie: peerCookie, origin: ORIGIN },
    }), { params: Promise.resolve({ segments: ["system-admin", "me"] }) });
    expect((await peerMeAfter.json() as { data: { systemAdmin: boolean } }).data.systemAdmin).toBe(true);

    const audits = await getPool().query<{ action: string }>(
      `select action from system_admin_audit order by created_at asc`,
    );
    const actions = audits.rows.map((r) => r.action);
    expect(actions).toContain("bootstrap.auto_grant");
    expect(actions).toContain("admin.invite.sent");
    expect(actions).toContain("admin.invite.activated");
  }, 180_000);
});
