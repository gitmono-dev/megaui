import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";
import { createTask, isOrion2Configured, OrionConfigError } from "@megaui/engine/services/orion2";

import { requireSystemAdmin } from "@/lib/system-admin/gate";

const ACTION = "orion.task.create";

export async function createOrionTaskForSystemAdmin(input: {
  readonly headers: Headers;
  readonly targets: readonly string[];
  readonly operationId: string;
}): Promise<{ readonly created: true }> {
  await requireSystemAdmin(input.headers);
  if (!isOrion2Configured()) {
    throw new OrionConfigError("ORION2_BASE_URL is not configured");
  }
  if (input.targets.length === 0) {
    throw new Error("targets must not be empty");
  }
  const actor = await requireSystemAdmin(input.headers);
  const fingerprint = createHash("sha256").update(input.targets.join(",")).digest("hex");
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
      return { created: true };
    }
    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state)
       values ($1, $2, $3, $4, $5, 'reserved')`,
      [input.operationId, actor.userId, ACTION, "orion", fingerprint],
    );
    await client.query("commit");

    try {
      await createTask({
        idempotencyKey: input.operationId,
        targets: [...input.targets],
      });
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'succeeded', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 200 })],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, 'orion', 'success', 'CREATE')`,
        [randomBytes(16).toString("hex"), actor.userId, ACTION],
      );
      await client.query("commit");
      return { created: true };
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
