import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { getPool } from "@megaui/database";
import { MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";

import { requireSystemCodeAdmin } from "./code-gate";
import { getCommonResultJson, postCommonResultVoid } from "./write-client";

const ACTION = "mega2.push-queue.run";

export async function runPushQueueAction(input: {
  readonly headers: Headers;
  readonly action: "pause" | "resume";
  readonly operationId: string;
}): Promise<{ readonly ran: true }> {
  const actor = await requireSystemCodeAdmin(input.headers);
  const snapshot = await getCommonResultJson("/api/v1/push-queue/snapshot", z.unknown(), { headers: input.headers }) as { paused?: boolean };
  const isPaused = snapshot.paused === true;
  if (input.action === "pause" && isPaused) return { ran: true };
  if (input.action === "resume" && !isPaused) return { ran: true };

  const fingerprint = createHash("sha256").update(input.action).digest("hex");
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
      return { ran: true };
    }
    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state, recovery_json)
       values ($1, $2, $3, $4, $5, 'reserved', $6::jsonb)`,
      [
        input.operationId,
        actor.systemActor.userId,
        ACTION,
        input.action,
        fingerprint,
        JSON.stringify({ wasPaused: isPaused }),
      ],
    );
    await client.query("commit");

    try {
      await postCommonResultVoid(`/api/v1/push-queue/${input.action}`, undefined, { headers: input.headers });
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'succeeded', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 200 })],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, $4, 'success', $5)`,
        [randomBytes(16).toString("hex"), actor.systemActor.userId, ACTION, input.action, input.action.toUpperCase()],
      );
      await client.query("commit");
      return { ran: true };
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

export async function compensatePushQueueAction(input: {
  readonly headers: Headers;
  readonly operationId: string;
  readonly newOperationId: string;
}): Promise<{ readonly ran: true }> {
  const operation = await getPool().query<{ target_ref: string; recovery_json: { wasPaused: boolean } }>(
    `select target_ref, recovery_json from system_admin_operation where id = $1 and action = $2`,
    [input.operationId, ACTION],
  );
  const row = operation.rows[0];
  if (!row) throw new Error("Operation not found");
  // The compensation is the other global POST only when the queue was running before pause,
  // or was paused before resume.
  if (row.target_ref === "pause" && row.recovery_json.wasPaused) return { ran: true };
  if (row.target_ref === "resume" && !row.recovery_json.wasPaused) return { ran: true };
  return runPushQueueAction({
    headers: input.headers,
    action: row.target_ref === "pause" ? "resume" : "pause",
    operationId: input.newOperationId,
  });
}
