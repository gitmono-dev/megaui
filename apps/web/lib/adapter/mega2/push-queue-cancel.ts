import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaBadRequestError, MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";

import { requireSystemCodeAdmin } from "./code-gate";
import { postCommonResultVoid } from "./write-client";

const ACTION = "mega2.push-queue.cancel";

export async function cancelPushQueueItem(input: {
  readonly headers: Headers;
  readonly id: string;
  readonly operationId: string;
}): Promise<{ readonly cancelled: true }> {
  if (!/^\d+$/.test(input.id)) {
    throw new MegaBadRequestError("Queue id must be a decimal integer");
  }
  const actor = await requireSystemCodeAdmin(input.headers);
  const fingerprint = createHash("sha256").update(input.id).digest("hex");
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
      return { cancelled: true };
    }
    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state)
       values ($1, $2, $3, $4, $5, 'reserved')`,
      [input.operationId, actor.systemActor.userId, ACTION, input.id, fingerprint],
    );
    await client.query("commit");

    try {
      await postCommonResultVoid(`/api/v1/push-queue/cancel/${input.id}`, undefined, { headers: input.headers });
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'succeeded', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 200 })],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, $4, 'success', 'CANCEL')`,
        [randomBytes(16).toString("hex"), actor.systemActor.userId, ACTION, input.id],
      );
      await client.query("commit");
      return { cancelled: true };
    } catch (error) {
      const definite = error instanceof MegaBadRequestError;
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = $2, result_json = $3::jsonb where id = $1`,
        [
          input.operationId,
          definite ? "failed" : "unknown",
          JSON.stringify({ http_status: 504, error_code: "UNKNOWN_OUTCOME" }),
        ],
      );
      await client.query("commit");
      if (definite) throw error;
      throw new MegaUpstreamUnknownError();
    }
  } catch (error) {
    try { await client.query("rollback"); } catch { /* already committed */ }
    throw error;
  } finally {
    client.release();
  }
}
