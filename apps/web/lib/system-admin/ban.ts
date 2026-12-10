import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MEGA_ERROR_CODES, MegaForbiddenError, MegaNotFoundError, MegaStableConflictError } from "@megaui/engine";

import {
  revokeAllMega2UserCredentials,
  type Mega2CredentialRevocation,
} from "@/lib/adapter/mega2/user-credentials-admin";
import { resolveWebSessionEntry } from "@/lib/enterprise-session";
import { mega2PrincipalOfUser } from "@/lib/mega2-session";
import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { SYSTEM_ADMIN_BOOTSTRAP_LOCK } from "@/lib/system-admin/bootstrap-seal";

/** Audit action of the Mega2 credential revocation that follows a ban. */
export const MEGA2_CREDENTIAL_REVOCATION_ACTION = "mega2.user.credentials.revoke_all";

/** Stable log key when the revocation outcome could not be written after a committed ban. */
export const MEGA2_CREDENTIAL_REVOCATION_RECORD_FAILED = "SYSTEM_ADMIN_BAN_MEGA2_REVOCATION_RECORD_FAILED";

export interface SystemAdminBanResult {
  readonly banned: boolean;
  /** Present when this request banned the user: the outcome of revoking their Mega2 credentials. */
  readonly mega2CredentialRevocation?: Mega2CredentialRevocation;
}

/**
 * The `system_admin_audit` result and reason code of a revocation outcome. A skipped or
 * locally refused attempt is `rejected`; a Mega2 refusal is `upstream_failed`; no or a
 * malformed response leaves the outcome `unknown`.
 */
export function mega2CredentialRevocationAudit(revocation: Mega2CredentialRevocation): {
  readonly result: "success" | "rejected" | "upstream_failed" | "unknown";
  readonly reasonCode: string;
} {
  switch (revocation.status) {
    case "revoked":
      return {
        result: "success",
        reasonCode: `REVOKED:tokens=${revocation.revokedTokens},ssh_keys=${revocation.revokedSshKeys}`,
      };
    case "skipped":
      return { result: "rejected", reasonCode: `SKIPPED:${revocation.reason.toUpperCase()}` };
    case "failed":
      if (revocation.code === "MEGA2_ADMIN_BEARER_INVALID") {
        return { result: "rejected", reasonCode: revocation.code };
      }
      if (revocation.code === "MEGA2_REJECTED") {
        return {
          result: "upstream_failed",
          reasonCode: revocation.statusCode === null ? revocation.code : `${revocation.code}:${revocation.statusCode}`,
        };
      }
      return { result: "unknown", reasonCode: revocation.code };
  }
}

/** The revocation outcome as stored under `result_json.mega2CredentialRevocation` (no upstream text). */
function revocationResultJson(revocation: Mega2CredentialRevocation): Record<string, unknown> {
  switch (revocation.status) {
    case "revoked":
      return { status: "revoked", revokedTokens: revocation.revokedTokens, revokedSshKeys: revocation.revokedSshKeys };
    case "skipped":
      return { status: "skipped", reason: revocation.reason };
    case "failed":
      return { status: "failed", code: revocation.code, statusCode: revocation.statusCode };
  }
}

/**
 * Runs after the ban has committed and the pooled connection is released, so the
 * HTTP call never holds the ban transaction or its advisory lock. The outcome is
 * written in one statement (audit row + the operation's `result_json`); a failure
 * to write it is logged under a stable key and does not undo or fail the ban.
 */
async function revokeBannedUserMega2Credentials(input: {
  readonly headers: Headers;
  readonly actorUserId: string;
  readonly targetUserId: string;
  readonly operationId: string;
  readonly principal: string | undefined;
}): Promise<Mega2CredentialRevocation> {
  const revocation: Mega2CredentialRevocation = input.principal
    ? await revokeAllMega2UserCredentials(input.principal, { actorCookieHeaders: input.headers })
    : { status: "skipped", reason: "no_principal" };
  const audit = mega2CredentialRevocationAudit(revocation);
  try {
    await getPool().query(
      `with operation as (
         update system_admin_operation
            set result_json = coalesce(result_json, '{}'::jsonb)
                  || jsonb_build_object('mega2CredentialRevocation', $7::jsonb),
                updated_at = now()
          where id = $3
       )
       insert into system_admin_audit
         (id, actor_user_id, actor_kind, action, target_user_id, target_ref, result, reason_code)
       values ($1, $2, 'user', $8, $4, $5, $6, $9)`,
      [
        randomBytes(16).toString("hex"),
        input.actorUserId,
        input.operationId,
        input.targetUserId,
        input.principal ?? null,
        audit.result,
        JSON.stringify(revocationResultJson(revocation)),
        MEGA2_CREDENTIAL_REVOCATION_ACTION,
        audit.reasonCode,
      ],
    );
  } catch {
    console.error(MEGA2_CREDENTIAL_REVOCATION_RECORD_FAILED);
  }
  return revocation;
}

export async function setSystemAdminBanned(input: {
  readonly headers: Headers;
  readonly targetUserId: string;
  readonly banned: boolean;
  readonly operationId: string;
}): Promise<SystemAdminBanResult> {
  const actor = await requireSystemAdmin(input.headers);
  const fingerprint = createHash("sha256").update(`${input.targetUserId}\n${input.banned}`).digest("hex");
  const client = await getPool().connect();
  let conflict: MegaStableConflictError | undefined;
  /** Set once this request has banned the target: whom to revoke in Mega2 after commit. */
  let revocationTarget: { readonly principal: string | undefined } | undefined;
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [SYSTEM_ADMIN_BOOTSTRAP_LOCK]);
    const existing = await client.query<{ request_fingerprint: string }>(
      `select request_fingerprint from system_admin_operation where id = $1`,
      [input.operationId],
    );
    if ((existing.rowCount ?? 0) === 1) {
      if (existing.rows[0]!.request_fingerprint !== fingerprint) {
        conflict = new MegaStableConflictError(MEGA_ERROR_CODES.OPERATION_MISMATCH);
      }
      await client.query("rollback");
      if (conflict) throw conflict;
      return { banned: input.banned };
    }
    const ids = [actor.userId, input.targetUserId].sort();
    await client.query(`select id from "user" where id = any($1::text[]) order by id for update`, [ids]);
    const operator = await client.query<{ ok: boolean }>(
      `select role = 'system_admin' and (banned is not true or ban_expires < clock_timestamp()) as ok
         from "user" where id = $1`,
      [actor.userId],
    );
    if (operator.rows[0]?.ok !== true) throw new MegaForbiddenError("SYSTEM_ADMIN_REQUIRED");
    const target = await client.query<{
      role: string | null;
      banned: boolean | null;
      ban_expires: Date | null;
      name: string;
      email: string | null;
      has_feishu_identity: boolean;
    }>(
      `select role, banned, ban_expires, name, email,
              exists(select 1 from feishu_identities as identity where identity.user_id = "user".id) as has_feishu_identity
         from "user" where id = $1`,
      [input.targetUserId],
    );
    if (!target.rows[0]) throw new MegaNotFoundError("User", input.targetUserId);
    const targetIsEffective = target.rows[0].role === "system_admin"
      && (target.rows[0].banned !== true || (target.rows[0].ban_expires !== null && target.rows[0].ban_expires < new Date()));
    const effective = await client.query<{ n: number }>(
      `select count(*)::int as n from "user"
        where role = 'system_admin' and (banned is not true or ban_expires < clock_timestamp())`,
    );
    const removesLast = input.banned && targetIsEffective && (effective.rows[0]?.n ?? 0) <= 1;
    if (removesLast) {
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
         values ($1, $2, 'user', 'system_admin.ban', $3, 'rejected', 'LAST_SYSTEM_ADMIN')`,
        [randomBytes(16).toString("hex"), actor.userId, input.targetUserId],
      );
      await client.query(
        `insert into system_admin_operation
           (id, actor_user_id, action, target_ref, request_fingerprint, state, result_json)
         values ($1, $2, 'system_admin.ban', $3, $4, 'failed', $5::jsonb)`,
        [input.operationId, actor.userId, input.targetUserId, fingerprint, JSON.stringify({ http_status: 409, error_code: "LAST_SYSTEM_ADMIN" })],
      );
      await client.query("commit");
      conflict = new MegaStableConflictError(MEGA_ERROR_CODES.LAST_SYSTEM_ADMIN);
    } else {
      if (input.banned) {
        await client.query(
          `update "user" set banned = true, ban_expires = null, ban_reason = 'system_admin' where id = $1`,
          [input.targetUserId],
        );
        await client.query(`delete from system_admin_session where user_id = $1`, [input.targetUserId]);
        await client.query(`delete from "session" where user_id = $1`, [input.targetUserId]);
        const row = target.rows[0];
        revocationTarget = {
          principal: mega2PrincipalOfUser({
            userId: input.targetUserId,
            name: row.name,
            email: row.email,
            feishu: row.has_feishu_identity === true || resolveWebSessionEntry() === "feishu",
          }),
        };
      } else {
        await client.query(
          `update "user" set banned = false, ban_expires = null, ban_reason = null where id = $1`,
          [input.targetUserId],
        );
      }
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
         values ($1, $2, 'user', 'system_admin.ban', $3, 'success', $4)`,
        [randomBytes(16).toString("hex"), actor.userId, input.targetUserId, input.banned ? "BAN" : "UNBAN"],
      );
      await client.query(
        `insert into system_admin_operation
           (id, actor_user_id, action, target_ref, request_fingerprint, state, result_json)
         values ($1, $2, 'system_admin.ban', $3, $4, 'succeeded', $5::jsonb)`,
        [input.operationId, actor.userId, input.targetUserId, fingerprint, JSON.stringify({ http_status: 200, banned: input.banned })],
      );
      await client.query("commit");
    }
  } catch (error) {
    try { await client.query("rollback"); } catch { /* already committed or closed */ }
    throw error;
  } finally {
    client.release();
  }
  if (conflict) throw conflict;
  if (!revocationTarget) return { banned: input.banned };
  const mega2CredentialRevocation = await revokeBannedUserMega2Credentials({
    headers: input.headers,
    actorUserId: actor.userId,
    targetUserId: input.targetUserId,
    operationId: input.operationId,
    principal: revocationTarget.principal,
  });
  return { banned: input.banned, mega2CredentialRevocation };
}
