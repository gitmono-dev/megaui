import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MEGA_ERROR_CODES, MegaForbiddenError, MegaNotFoundError, MegaStableConflictError } from "@megaui/engine";

import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { SYSTEM_ADMIN_BOOTSTRAP_LOCK } from "@/lib/system-admin/bootstrap-seal";

export async function setSystemAdminBanned(input: {
  readonly headers: Headers;
  readonly targetUserId: string;
  readonly banned: boolean;
  readonly operationId: string;
}): Promise<{ readonly banned: boolean }> {
  const actor = await requireSystemAdmin(input.headers);
  const fingerprint = createHash("sha256").update(`${input.targetUserId}\n${input.banned}`).digest("hex");
  const client = await getPool().connect();
  let conflict: MegaStableConflictError | undefined;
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
    const target = await client.query<{ role: string | null; banned: boolean | null; ban_expires: Date | null }>(
      `select role, banned, ban_expires from "user" where id = $1`,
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
  return { banned: input.banned };
}
