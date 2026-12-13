import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import {
  MegaBadRequestError,
  MegaConflictError,
  MegaForbiddenError,
  MegaNotFoundError,
  MegaUnauthorizedError,
} from "@megaui/engine";
import { createEmailSender } from "@megaui/email";

import { consumeSystemAdminBootstrap } from "./bootstrap";
import { SYSTEM_ADMIN_BOOTSTRAP_LOCK } from "./bootstrap-seal";
import {
  bootstrapMega2CedarRootAdmin,
  type Mega2CedarBootstrapOutcome,
} from "../adapter/mega2/cedar-bootstrap";
import { readMailOverride } from "../mail-settings";
import { resolveAuthMailRuntime } from "../email-runtime";
import { getRuntimeSecrets } from "../env";
import { feishuMega2Principal } from "../mega2-principal";

function isEffectiveAdminAccount(
  row: { readonly role: string | null; readonly banned: boolean | null; readonly banExpires: Date | null },
  now = new Date(),
): boolean {
  if (row.role !== "system_admin") return false;
  if (row.banned !== true) return true;
  return row.banExpires !== null && row.banExpires.getTime() < now.getTime();
}

function isImpersonatedSession(impersonatedBy: string | null | undefined): boolean {
  return typeof impersonatedBy === "string" && impersonatedBy.trim() !== "";
}

const ASCII_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export interface FeishuLoginProofInput {
  readonly userId: string;
  readonly sessionId: string;
  readonly email: string;
}

/** Audit action of the Mega2 Cedar root-admin bootstrap that follows a Feishu admin sign-in. */
export const MEGA2_CEDAR_BOOTSTRAP_ACTION = "mega2.cedar.bootstrap_root_admin";

/** Stable log key when the bootstrap outcome could not be written; the sign-in still succeeds. */
export const MEGA2_CEDAR_BOOTSTRAP_RECORD_FAILED = "SYSTEM_ADMIN_MEGA2_CEDAR_BOOTSTRAP_RECORD_FAILED";

/**
 * The `system_admin_audit` row of a bootstrap outcome, or `null` for none: a skipped call
 * and Mega2's idempotent 409 (`already_bootstrapped`, every later admin sign-in) write no
 * row. A locally refused attempt is `rejected`; a Mega2 refusal or redirect is
 * `upstream_failed`; no or a malformed response leaves the outcome `unknown`.
 */
export function mega2CedarBootstrapAudit(outcome: Mega2CedarBootstrapOutcome): {
  readonly result: "success" | "rejected" | "upstream_failed" | "unknown";
  readonly reasonCode: string;
} | null {
  switch (outcome.status) {
    case "skipped":
    case "already_bootstrapped":
      return null;
    case "bootstrapped":
      return {
        result: "success",
        reasonCode: `BOOTSTRAPPED:removed_placeholders=${outcome.removedPlaceholders.length}`,
      };
    case "failed":
      if (outcome.code === "MEGA2_ADMIN_BEARER_INVALID") {
        return { result: "rejected", reasonCode: outcome.code };
      }
      if (outcome.code === "MEGA2_REJECTED" || outcome.code === "MEGA2_REDIRECT") {
        return {
          result: "upstream_failed",
          reasonCode: outcome.statusCode === undefined ? outcome.code : `${outcome.code}:${outcome.statusCode}`,
        };
      }
      return { result: "unknown", reasonCode: outcome.code };
  }
}

/**
 * Runs after the login proof committed and its connection was released, so the HTTP call
 * never holds the transaction or the bootstrap advisory lock. It never throws: the caller
 * deletes the new session on any error, and Mega2 or the audit write must not block a
 * Feishu sign-in.
 */
async function bootstrapMega2CedarAfterFeishuLogin(userId: string): Promise<void> {
  try {
    const principal = feishuMega2Principal(userId);
    const audit = mega2CedarBootstrapAudit(await bootstrapMega2CedarRootAdmin(principal));
    if (!audit) return;
    await getPool().query(
      `insert into system_admin_audit
         (id, actor_user_id, actor_kind, action, target_user_id, target_ref, result, reason_code)
       values ($1, $2, 'user', $3, $2, $4, $5, $6)`,
      [randomBytes(16).toString("hex"), userId, MEGA2_CEDAR_BOOTSTRAP_ACTION, principal, audit.result, audit.reasonCode],
    );
  } catch {
    try {
      console.error(MEGA2_CEDAR_BOOTSTRAP_RECORD_FAILED);
    } catch {
      // The sign-in does not depend on the logger.
    }
  }
}

/**
 * ADM-19: after a Feishu session marker is written, record the email from that
 * verification and, only when the user is already `system_admin`, a session credential.
 * This never changes `user.role` (only `consumeSystemAdminBootstrap` may promote).
 * When the user is `system_admin` after the proof (including a promotion by a pending
 * bootstrap email in this transaction), Mega2's Cedar root admin is then bootstrapped
 * as `fs_<user ID>` once the transaction has committed.
 */
export async function recordFeishuLoginProof(input: FeishuLoginProofInput): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  // Assigned only on the path that commits the proof; every other path returns or throws.
  let isSystemAdminAfterProof: boolean;
  try {
    await client.query("begin");
    const session = await client.query<{ impersonated_by: string | null }>(
      `select impersonated_by from "session" where id = $1`,
      [input.sessionId],
    );
    if (isImpersonatedSession(session.rows[0]?.impersonated_by)) {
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
    isSystemAdminAfterProof = role.rows[0]?.role === "system_admin";
    if (isSystemAdminAfterProof) {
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
  if (isSystemAdminAfterProof) await bootstrapMega2CedarAfterFeishuLogin(input.userId);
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
  if (isImpersonatedSession(session.rows[0]?.impersonated_by)) return;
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

/**
 * Req #8:
 * - On login/signup with an unconsumed deploy bootstrap email, automatically promote the
 *   user to `system_admin`, record verified login proof, and issue a session credential
 *   without requiring email activation.
 * - On subsequent logins of an effective deploy/verified system admin, issue the session
 *   credential automatically.
 * - Keeps Google OAuth proof recording intact and leaves non-bootstrap users untouched.
 */
export async function handleSessionCreatedSystemAdmin(input: {
  readonly id: string;
  readonly userId: string;
}): Promise<void> {
  await recordOAuthSessionProof(input);

  const pool = getPool();
  const sessionResult = await pool.query<{ impersonated_by: string | null }>(
    `select impersonated_by from "session" where id = $1`,
    [input.id],
  );
  if (sessionResult.rowCount === 0 || isImpersonatedSession(sessionResult.rows[0]?.impersonated_by)) {
    return;
  }

  const userResult = await pool.query<{
    email: string;
    role: string | null;
    banned: boolean | null;
    ban_expires: Date | null;
  }>(
    `select email, role, banned, ban_expires from "user" where id = $1`,
    [input.userId],
  );
  const account = userResult.rows[0];
  if (!account) return;
  const email = normalizeEmail(account.email);
  if (!ASCII_EMAIL.test(email) || email.length > ASCII_EMAIL_LIMIT) return;

  const isBanned =
    account.banned === true &&
    (account.ban_expires === null || account.ban_expires.getTime() >= Date.now());
  if (isBanned) return;

  const pendingBootstrap = await pool.query(
    `select 1 from system_admin_bootstrap
      where email_normalized = lower($1 COLLATE "C") and consumed_at is null
      limit 1`,
    [email],
  );

  if ((pendingBootstrap.rowCount ?? 0) > 0) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock($1)", [SYSTEM_ADMIN_BOOTSTRAP_LOCK]);
      const holders = await client.query<{ n: number }>(
        `select count(*)::int as n from "user" where lower(email COLLATE "C") = lower($1 COLLATE "C")`,
        [email],
      );
      if ((holders.rows[0]?.n ?? 0) > 1) {
        await client.query(
          `insert into system_admin_audit
             (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
           values ($1, $2, 'user', 'bootstrap.auto_grant', $2, 'rejected', 'MULTIPLE_USERS')`,
          [randomBytes(16).toString("hex"), input.userId],
        );
        await client.query("commit");
        return;
      }
      const consumed = await client.query(
        `update system_admin_bootstrap
            set consumed_at = now(), consumed_user_id = $2
          where email_normalized = lower($1 COLLATE "C") and consumed_at is null`,
        [email, input.userId],
      );
      if ((consumed.rowCount ?? 0) === 1) {
        await client.query(`update "user" set role = 'system_admin' where id = $1`, [input.userId]);
        await client.query(
          `insert into system_admin_login_proof (id, user_id, email_normalized, method)
           values ($1, $2, $3, 'legacy_verified')`,
          [randomBytes(16).toString("hex"), input.userId, email],
        );
        await issueCredential(client, input.id, input.userId);
        await client.query(
          `insert into system_admin_audit
             (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
           values ($1, $2, 'user', 'bootstrap.auto_grant', $2, 'success', 'DEPLOY_ADMIN_EMAIL')`,
          [randomBytes(16).toString("hex"), input.userId],
        );
      }
      await client.query("commit");
    } catch (error) {
      try { await client.query("rollback"); } catch { /* already closed */ }
      await pool.query(`delete from "session" where id = $1`, [input.id]);
      if (error instanceof SystemAdminCredentialError) throw error;
      throw new SystemAdminCredentialError();
    } finally {
      client.release();
    }
    return;
  }

  if (isEffectiveAdminAccount({ role: account.role, banned: account.banned, banExpires: account.ban_expires })) {
    const trusted = await pool.query(
      `select 1
         where exists (
           select 1 from system_admin_bootstrap where consumed_user_id = $1
         )
         or exists (
           select 1 from system_admin_login_proof
            where user_id = $1 and lower(email_normalized COLLATE "C") = lower($2 COLLATE "C")
         )`,
      [input.userId, email],
    );
    if ((trusted.rowCount ?? 0) > 0) {
      await issueCredential(pool, input.id, input.userId);
    }
  }
}

export async function inviteSystemAdminByEmail(input: {
  readonly actorUserId: string;
  readonly email: string;
}): Promise<{ readonly invited: true; readonly targetUserId: string; readonly email: string }> {
  const email = normalizeEmail(input.email);
  if (!ASCII_EMAIL.test(email) || email.length > ASCII_EMAIL_LIMIT) {
    throw new MegaBadRequestError("INVALID_EMAIL");
  }
  const pool = getPool();
  const targetResult = await pool.query<{
    id: string;
    email: string;
    role: string | null;
    banned: boolean | null;
    ban_expires: Date | null;
  }>(
    `select id, email, role, banned, ban_expires
       from "user"
      where lower(email COLLATE "C") = lower($1 COLLATE "C")
      limit 2`,
    [email],
  );
  if (targetResult.rows.length > 1) {
    throw new MegaConflictError("MULTIPLE_USERS");
  }
  const target = targetResult.rows[0];
  if (!target) {
    throw new MegaNotFoundError("User", email);
  }
  if (target.role === "system_admin") {
    throw new MegaConflictError("ALREADY_SYSTEM_ADMIN");
  }
  const targetBanned =
    target.banned === true &&
    (target.ban_expires === null || target.ban_expires.getTime() >= Date.now());
  if (targetBanned) {
    throw new MegaForbiddenError("USER_BANNED");
  }

  const recent = await pool.query(
    `select 1 from system_admin_email_token
      where user_id = $1
        and purpose = 'admin_grant'
        and consumed_at is null
        and expires_at > now() + interval '23 hours 59 minutes'
      limit 1`,
    [target.id],
  );
  if ((recent.rowCount ?? 0) > 0) {
    throw new MegaConflictError("ADMIN_INVITE_RATE_LIMIT");
  }

  const token = randomBytes(32).toString("base64url");
  await pool.query(
    `insert into system_admin_email_token
       (token_hash, user_id, email_normalized, purpose, invited_by_user_id, expires_at)
     values ($1, $2, $3, 'admin_grant', $4, now() + interval '24 hours')`,
    [sha256(token), target.id, email, input.actorUserId],
  );

  const secrets = getRuntimeSecrets();
  const { defaultFrom, provider } = (await readMailOverride()) ?? resolveAuthMailRuntime();
  const sender = createEmailSender({ defaultFrom, provider });
  const sent = await sender.sendVerificationEmail(email, {
    name: email,
    verificationUrl: `${secrets.appBaseUrl}/system-admin/verify-email?token=${token}`,
    expiryHours: 24,
    appName: secrets.appName,
    locale: "en",
  });
  if (!sent.success) {
    await pool.query(`delete from system_admin_email_token where token_hash = $1`, [sha256(token)]);
    throw new Error("ADMIN_INVITE_SEND_FAILED");
  }

  await pool.query(
    `insert into system_admin_audit
       (id, actor_user_id, actor_kind, action, target_user_id, target_ref, result, reason_code)
     values ($1, $2, 'user', 'admin.invite.sent', $3, $4, 'success', 'EMAIL_VERIFICATION_REQUIRED')`,
    [randomBytes(16).toString("hex"), input.actorUserId, target.id, email],
  );

  return { invited: true, targetUserId: target.id, email };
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
  const { defaultFrom, provider } = (await readMailOverride()) ?? resolveAuthMailRuntime();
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

export async function consumeLegacyEmailVerification(
  token: string,
  options?: { readonly sessionId?: string; readonly actorUserId?: string },
): Promise<{ readonly sessionId: string; readonly activated?: boolean }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const consumed = await client.query<{
      user_id: string;
      email_normalized: string;
      purpose: string;
      invited_by_user_id: string | null;
    }>(
      `update system_admin_email_token
          set consumed_at = now()
        where token_hash = $1 and consumed_at is null and expires_at > now()
        returning user_id, email_normalized, purpose, invited_by_user_id`,
      [sha256(token)],
    );
    const row = consumed.rows[0];
    if (!row) throw new MegaForbiddenError("VERIFY_EMAIL_TOKEN");

    if (row.purpose === "admin_grant") {
      if (options?.actorUserId && options.actorUserId !== row.user_id) {
        throw new MegaForbiddenError("VERIFY_EMAIL_OWNER");
      }
      const target = await client.query<{
        banned: boolean | null;
        ban_expires: Date | null;
      }>(`select banned, ban_expires from "user" where id = $1`, [row.user_id]);
      const targetRow = target.rows[0];
      if (!targetRow) throw new MegaForbiddenError("VERIFY_EMAIL_TOKEN");
      const targetBanned =
        targetRow.banned === true &&
        (targetRow.ban_expires === null || targetRow.ban_expires.getTime() >= Date.now());
      if (targetBanned) throw new MegaForbiddenError("USER_BANNED");

      await client.query(`update "user" set role = 'system_admin' where id = $1`, [row.user_id]);
      await client.query(
        `insert into system_admin_login_proof (id, user_id, email_normalized, method)
         values ($1, $2, $3, 'legacy_verified')`,
        [randomBytes(16).toString("hex"), row.user_id, row.email_normalized],
      );

      let boundSessionId = options?.sessionId;
      if (boundSessionId) {
        const activeSession = await client.query<{
          user_id: string;
          impersonated_by: string | null;
        }>(`select user_id, impersonated_by from "session" where id = $1`, [boundSessionId]);
        const sRow = activeSession.rows[0];
        if (!sRow || sRow.user_id !== row.user_id || isImpersonatedSession(sRow.impersonated_by)) {
          throw new MegaForbiddenError("VERIFY_EMAIL_OWNER");
        }
      } else {
        boundSessionId = randomBytes(16).toString("hex");
        const sessionToken = randomBytes(32).toString("base64url");
        await client.query(
          `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
           values ($1, now() + interval '8 hours', $2, now(), now(), $3)`,
          [boundSessionId, sessionToken, row.user_id],
        );
      }
      await issueCredential(client, boundSessionId, row.user_id);
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_user_id, target_ref, result, reason_code)
         values ($1, $2, 'user', 'admin.invite.activated', $3, $4, 'success', 'EMAIL_ACTIVATED')`,
        [randomBytes(16).toString("hex"), row.invited_by_user_id ?? row.user_id, row.user_id, row.email_normalized],
      );
      await client.query("commit");
      return { sessionId: boundSessionId, activated: true };
    }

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
