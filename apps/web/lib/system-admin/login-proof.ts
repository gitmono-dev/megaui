import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaConflictError, MegaForbiddenError, MegaUnauthorizedError } from "@megaui/engine";
import { createEmailSender } from "@megaui/email";

import { consumeSystemAdminBootstrap } from "@/lib/system-admin/bootstrap";
import { systemAdminCredentialAllowed } from "@/lib/enterprise-session";
import { resolveAuthMailRuntime } from "@/lib/email-runtime";
import { getRuntimeSecrets } from "@/lib/env";

const ASCII_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export interface FeishuLoginProofInput {
  readonly userId: string;
  readonly sessionId: string;
  readonly email: string;
}

/**
 * ADM-19: after a Feishu session marker is written, record the email from that
 * verification and, only when the user is already `system_admin`, a session credential.
 * This never changes `user.role`.
 */
export async function recordFeishuLoginProof(input: FeishuLoginProofInput): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("begin");
    const session = await client.query<{ impersonated_by: string | null }>(
      `select impersonated_by from "session" where id = $1`,
      [input.sessionId],
    );
    const impersonated = session.rows[0]?.impersonated_by;
    if (typeof impersonated === "string" && impersonated.trim() !== "") {
      await client.query("commit");
      return;
    }
    const same = await client.query<{ match: boolean; role: string | null }>(
      `select lower($1 COLLATE "C") = lower(email COLLATE "C") as match, role
         from "user" where id = $2`,
      [input.email, input.userId],
    );
    const row = same.rows[0];
    const emailOk = row?.match === true && input.email.length <= 320 && ASCII_EMAIL.test(input.email);
    if (!emailOk) {
      await client.query(
        `delete from system_admin_login_proof where user_id = $1 and method = 'feishu'`,
        [input.userId],
      );
      await client.query("commit");
      return;
    }
    await client.query(
      `insert into system_admin_login_proof (id, user_id, email_normalized, method)
       values ($1, $2, $3, 'feishu')`,
      [randomBytes(16).toString("hex"), input.userId, input.email],
    );
    await consumeSystemAdminBootstrap(client, { userId: input.userId, email: input.email });
    const role = await client.query<{ role: string | null }>(`select role from "user" where id = $1`, [input.userId]);
    if (role.rows[0]?.role === "system_admin") {
      await client.query(
        `insert into system_admin_session (session_id, user_id) values ($1, $2)
         on conflict (session_id) do nothing`,
        [input.sessionId, input.userId],
      );
    }
    await client.query("commit");
  } catch (error) {
    try { await client.query("rollback"); } catch { /* the caller deletes the session */ }
    throw error;
  } finally {
    client.release(new Error("return system-admin connection"));
  }
}

const ASCII_EMAIL_LIMIT = 320;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

async function userRow(userId: string): Promise<{ email: string; role: string | null; emailVerified: boolean } | undefined> {
  const result = await getPool().query<{ email: string; role: string | null; email_verified: boolean }>(
    `select email, role, email_verified from "user" where id = $1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return { email: row.email, role: row.role, emailVerified: row.email_verified };
}

export class SystemAdminCredentialError extends Error {
  readonly status = 503;
  constructor() {
    super("SYSTEM_ADMIN_CREDENTIAL_FAILED");
    this.name = "SystemAdminCredentialError";
  }
}

async function issueCredential(client: { query: (text: string, values?: unknown[]) => Promise<unknown> }, sessionId: string, userId: string): Promise<void> {
  await client.query(
    `insert into system_admin_session (session_id, user_id) values ($1, $2)
     on conflict (session_id) do nothing`,
    [sessionId, userId],
  );
}

/** ADM-35/36: Google writes oauth_verified and consumes bootstrap. GitHub does neither. */
export async function recordOAuthSessionProof(input: { readonly id: string; readonly userId: string }): Promise<void> {
  const pool = getPool();
  const session = await pool.query<{ impersonated_by: string | null }>(
    `select impersonated_by from "session" where id = $1`,
    [input.id],
  );
  if (!systemAdminCredentialAllowed({ impersonatedBy: session.rows[0]?.impersonated_by ?? null })) return;
  const account = await pool.query<{ provider_id: string }>(
    `select provider_id from account where user_id = $1 order by created_at desc limit 1`,
    [input.userId],
  );
  if (account.rows[0]?.provider_id !== "google") return;
  const user = await userRow(input.userId);
  if (!user?.emailVerified) return;
  const email = normalizeEmail(user.email);
  if (!ASCII_EMAIL.test(email) || email.length > ASCII_EMAIL_LIMIT) return;
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into system_admin_login_proof (id, user_id, email_normalized, method) values ($1, $2, $3, 'oauth_verified')`,
      [randomBytes(16).toString("hex"), input.userId, email],
    );
    if (user.role === "system_admin") await issueCredential(client, input.id, input.userId);
    const consumed = await consumeSystemAdminBootstrap(client, { userId: input.userId, email });
    if (consumed === "granted") await issueCredential(client, input.id, input.userId);
    await client.query("commit");
  } catch (error) {
    try { await client.query("rollback"); } catch { /* already closed */ }
    await pool.query(`delete from "session" where id = $1`, [input.id]);
    if (error instanceof SystemAdminCredentialError) throw error;
    throw new SystemAdminCredentialError();
  } finally {
    client.release();
  }
}

export async function requestLegacyEmailVerification(input: {
  readonly userId: string;
  readonly requestedEmail?: string;
}): Promise<{ readonly accepted: true }> {
  const user = await userRow(input.userId);
  if (!user) throw new MegaUnauthorizedError("A signed-in session is required");
  const email = normalizeEmail(user.email);
  if (input.requestedEmail !== undefined && normalizeEmail(input.requestedEmail) !== email) {
    throw new MegaForbiddenError("VERIFY_EMAIL_OWNER");
  }
  const recent = await getPool().query(
    `select 1 from system_admin_email_token
      where user_id = $1 and consumed_at is null and expires_at > now() + interval '14 minutes'
      limit 1`,
    [input.userId],
  );
  if ((recent.rowCount ?? 0) > 0) throw new MegaConflictError("VERIFY_EMAIL_RATE_LIMIT");
  const token = randomBytes(32).toString("base64url");
  await getPool().query(
    `insert into system_admin_email_token (token_hash, user_id, email_normalized, expires_at)
     values ($1, $2, $3, now() + interval '15 minutes')`,
    [sha256(token), input.userId, email],
  );
  const secrets = getRuntimeSecrets();
  const { defaultFrom, provider } = resolveAuthMailRuntime();
  const sender = createEmailSender({ defaultFrom, provider });
  const sent = await sender.sendVerificationEmail(email, {
    name: email,
    verificationUrl: `${secrets.appBaseUrl}/system-admin/verify-email?token=${token}`,
    expiryHours: 1,
    appName: secrets.appName,
    locale: "en",
  });
  if (!sent.success) {
    await getPool().query(`delete from system_admin_email_token where token_hash = $1`, [sha256(token)]);
    throw new Error("VERIFY_EMAIL_SEND_FAILED");
  }
  return { accepted: true };
}

export async function consumeLegacyEmailVerification(token: string): Promise<{ readonly sessionId: string }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const consumed = await client.query<{ user_id: string; email_normalized: string }>(
      `update system_admin_email_token
          set consumed_at = now()
        where token_hash = $1 and consumed_at is null and expires_at > now()
        returning user_id, email_normalized`,
      [sha256(token)],
    );
    const row = consumed.rows[0];
    if (!row) throw new MegaForbiddenError("VERIFY_EMAIL_TOKEN");
    const user = await client.query<{ role: string | null }>(`select role from "user" where id = $1`, [row.user_id]);
    const sessionId = randomBytes(16).toString("hex");
    const sessionToken = randomBytes(32).toString("base64url");
    await client.query(
      `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
       values ($1, now() + interval '8 hours', $2, now(), now(), $3)`,
      [sessionId, sessionToken, row.user_id],
    );
    await client.query(
      `insert into system_admin_login_proof (id, user_id, email_normalized, method)
       values ($1, $2, $3, 'legacy_verified')`,
      [randomBytes(16).toString("hex"), row.user_id, row.email_normalized],
    );
    if (user.rows[0]?.role === "system_admin") await issueCredential(client, sessionId, row.user_id);
    const grant = await consumeSystemAdminBootstrap(client, { userId: row.user_id, email: row.email_normalized });
    if (grant === "granted") await issueCredential(client, sessionId, row.user_id);
    await client.query("commit");
    return { sessionId };
  } catch (error) {
    try { await client.query("rollback"); } catch { /* already closed */ }
    if (error instanceof MegaForbiddenError) throw error;
    throw new SystemAdminCredentialError();
  } finally {
    client.release();
  }
}
