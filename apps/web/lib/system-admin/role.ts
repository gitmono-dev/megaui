import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MEGA_ERROR_CODES, MegaForbiddenError, MegaNotFoundError, MegaStableConflictError } from "@megaui/engine";

import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { SYSTEM_ADMIN_BOOTSTRAP_LOCK } from "@/lib/system-admin/bootstrap-seal";

export function roleChangeRemovesLastAdmin(input: {
  readonly effectiveCount: number;
  readonly targetIsEffective: boolean;
  readonly nextRole: "system_admin" | "user";
}): boolean {
  return input.nextRole === "user" && input.targetIsEffective && input.effectiveCount <= 1;
}

export async function changeSystemAdminRole(input: {
  readonly headers: Headers;
  readonly targetUserId: string;
  readonly role: "system_admin" | "user";
  readonly operationId: string;
}): Promise<{ readonly role: "system_admin" | "user" }> {
  const actor = await requireSystemAdmin(input.headers);
  const fingerprint = createHash("sha256").update(`${input.targetUserId}\n${input.role}`).digest("hex");
  const client = await getPool().connect();
  let conflict: MegaStableConflictError | undefined;
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [SYSTEM_ADMIN_BOOTSTRAP_LOCK]);
    const existing = await client.query<{ request_fingerprint: string; result_json: { http_status?: number; error_code?: string } }>(
      `select request_fingerprint, result_json from system_admin_operation where id = $1`,
      [input.operationId],
    );
    if ((existing.rowCount ?? 0) === 1) {
      if (existing.rows[0]!.request_fingerprint !== fingerprint) {
        conflict = new MegaStableConflictError(MEGA_ERROR_CODES.OPERATION_MISMATCH);
      }
      await client.query("rollback");
      if (conflict) throw conflict;
      return { role: input.role };
    }
    const ids = [actor.userId, input.targetUserId].sort();
    await client.query(`select id from "user" where id = any($1::text[]) order by id for update`, [ids]);
    const operator = await client.query<{ ok: boolean }>(
      `select role = 'system_admin' and (banned is not true or ban_expires < clock_timestamp()) as ok
         from "user" where id = $1`,
      [actor.userId],
    );
    if (operator.rows[0]?.ok !== true) throw new MegaForbiddenError("SYSTEM_ADMIN_REQUIRED");
    const target = await client.query<{ role: string | null; banned: boolean | null; email: string }>(
      `select role, banned, email from "user" where id = $1`,
      [input.targetUserId],
    );
    if (!target.rows[0]) throw new MegaNotFoundError("User", input.targetUserId);
    if (input.role === "system_admin") {
      const proof = await client.query(
        `select 1 from system_admin_login_proof proof
          where proof.user_id = $1
            and lower(proof.email_normalized COLLATE "C") = lower($2 COLLATE "C")
          limit 1`,
        [input.targetUserId, target.rows[0].email],
      );
      if ((proof.rowCount ?? 0) === 0) throw new MegaNotFoundError("User", input.targetUserId);
    }
    const effective = await client.query<{ n: number }>(
      `select count(*)::int as n from "user"
        where role = 'system_admin' and (banned is not true or ban_expires < clock_timestamp())`,
    );
    const targetIsEffective = target.rows[0].role === "system_admin" && target.rows[0].banned !== true;
    if (roleChangeRemovesLastAdmin({
      effectiveCount: effective.rows[0]?.n ?? 0,
      targetIsEffective,
      nextRole: input.role,
    })) {
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
         values ($1, $2, 'user', 'system_admin.role', $3, 'rejected', 'LAST_SYSTEM_ADMIN')`,
        [randomBytes(16).toString("hex"), actor.userId, input.targetUserId],
      );
      await client.query(
        `insert into system_admin_operation
           (id, actor_user_id, action, target_ref, request_fingerprint, state, result_json)
         values ($1, $2, 'system_admin.role', $3, $4, 'failed', $5::jsonb)`,
        [input.operationId, actor.userId, input.targetUserId, fingerprint, JSON.stringify({ http_status: 409, error_code: "LAST_SYSTEM_ADMIN" })],
      );
      await client.query("commit");
      conflict = new MegaStableConflictError(MEGA_ERROR_CODES.LAST_SYSTEM_ADMIN);
    } else {
      await client.query(`update "user" set role = $2 where id = $1`, [input.targetUserId, input.role]);
      if (input.role === "user") {
        await client.query(`delete from system_admin_session where user_id = $1`, [input.targetUserId]);
      }
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
         values ($1, $2, 'user', 'system_admin.role', $3, 'success', $4)`,
        [randomBytes(16).toString("hex"), actor.userId, input.targetUserId, input.role === "system_admin" ? "GRANT" : "REVOKE"],
      );
      await client.query(
        `insert into system_admin_operation
           (id, actor_user_id, action, target_ref, request_fingerprint, state, result_json)
         values ($1, $2, 'system_admin.role', $3, $4, 'succeeded', $5::jsonb)`,
        [input.operationId, actor.userId, input.targetUserId, fingerprint, JSON.stringify({ http_status: 200, role: input.role })],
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
  return { role: input.role };
}
