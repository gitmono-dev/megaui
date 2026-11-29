import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";
import { z } from "zod";

import { requireSystemCodeAdmin } from "./code-gate";
import { deleteCommonResultJson } from "./write-client";

const ACTION = "mega2.group.member.remove";
const removeSchema = z.object({ removed: z.boolean() });

export async function removeMega2GroupMember(input: {
  readonly headers: Headers;
  readonly groupId: string;
  readonly username: string;
  readonly operationId: string;
}): Promise<{ readonly removed: boolean }> {
  const actor = await requireSystemCodeAdmin(input.headers);
  const fingerprint = createHash("sha256").update(`${input.groupId}\n${input.username}`).digest("hex");
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [814021]);
    const existing = await client.query<{ state: string; request_fingerprint: string }>(
      `select state, request_fingerprint from system_admin_operation where id = $1`,
      [input.operationId],
    );
    if ((existing.rowCount ?? 0) === 1) {
      await client.query("rollback");
      if (existing.rows[0]!.request_fingerprint !== fingerprint) {
        throw new MegaStableConflictError(MEGA_ERROR_CODES.OPERATION_MISMATCH);
      }
      if (existing.rows[0]!.state === "unknown" || existing.rows[0]!.state === "reserved") {
        throw new MegaStableConflictError(MEGA_ERROR_CODES.UNKNOWN_OUTCOME);
      }
      return { removed: true };
    }
    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state)
       values ($1, $2, $3, $4, $5, 'reserved')`,
      [input.operationId, actor.systemActor.userId, ACTION, `${input.groupId}/${input.username}`, fingerprint],
    );
    await client.query("commit");

    try {
      const result = await deleteCommonResultJson(
        `/api/v1/admin/groups/${input.groupId}/members/${encodeURIComponent(input.username)}`,
        removeSchema,
        { headers: input.headers },
      );
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = $2, result_json = $3::jsonb where id = $1`,
        [
          input.operationId,
          result.removed ? "succeeded" : "failed",
          JSON.stringify({ http_status: 200, removed: result.removed }),
        ],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, $4, $5, $6)`,
        [
          randomBytes(16).toString("hex"),
          actor.systemActor.userId,
          ACTION,
          `${input.groupId}/${input.username}`,
          result.removed ? "success" : "upstream_failed",
          result.removed ? "REMOVE" : "UPSTREAM_NO_CHANGE",
        ],
      );
      await client.query("commit");
      return { removed: result.removed };
    } catch (error) {
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'unknown', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 504, error_code: "UNKNOWN_OUTCOME" })],
      );
      await client.query("commit");
      throw new MegaUpstreamUnknownError();
    }
  } catch (error) {
    try { await client.query("rollback"); } catch { /* already committed */ }
    throw error;
  } finally {
    client.release();
  }
}
