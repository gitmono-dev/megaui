import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaBadRequestError, MegaConflictError, MegaNotFoundError, MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";
import { z } from "zod";

import { requireSystemCodeAdmin } from "./code-gate";
import { listNotificationEventTypes } from "./notification-event-types-read";
import { putCommonResultJson } from "./write-client";

const ACTION = "mega2.notification.update";
const eventTypeSchema = z.object({
  event_type: z.object({
    code: z.string(),
    category: z.string(),
    description: z.string(),
    system_required: z.boolean(),
    default_enabled: z.boolean(),
  }),
});

export async function updateNotificationEventType(input: {
  readonly headers: Headers;
  readonly code: string;
  readonly category: string;
  readonly description: string;
  readonly systemRequired: boolean;
  readonly defaultEnabled: boolean;
  readonly operationId: string;
}): Promise<{ readonly updated: true }> {
  const category = input.category.trim();
  const description = input.description.trim();
  if (category === "" || description === "") {
    throw new MegaBadRequestError("Category and description must not be empty");
  }
  const actor = await requireSystemCodeAdmin(input.headers);
  const existing = await listNotificationEventTypes(input.headers);
  const previous = existing.eventTypes.find(item => item.code === input.code);
  if (!previous) throw new MegaNotFoundError("NotificationEventType", input.code);

  const fingerprint = createHash("sha256").update(`${input.code}\n${category}\n${description}\n${input.systemRequired}\n${input.defaultEnabled}`).digest("hex");
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [814021]);
    const replay = await client.query<{ state: string; request_fingerprint: string }>(
      `select state, request_fingerprint from system_admin_operation where id = $1`,
      [input.operationId],
    );
    if ((replay.rowCount ?? 0) === 1) {
      await client.query("rollback");
      if (replay.rows[0]!.request_fingerprint !== fingerprint) {
        throw new MegaStableConflictError(MEGA_ERROR_CODES.OPERATION_MISMATCH);
      }
      if (replay.rows[0]!.state === "unknown" || replay.rows[0]!.state === "reserved") {
        throw new MegaStableConflictError(MEGA_ERROR_CODES.UNKNOWN_OUTCOME);
      }
      return { updated: true };
    }
    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state, recovery_json)
       values ($1, $2, $3, $4, $5, 'reserved', $6::jsonb)`,
      [
        input.operationId,
        actor.systemActor.userId,
        ACTION,
        input.code,
        fingerprint,
        JSON.stringify(previous),
      ],
    );
    await client.query("commit");

    try {
      await putCommonResultJson(`/api/v1/admin/notification-event-types/${encodeURIComponent(input.code)}`, {
        category,
        description,
        system_required: input.systemRequired,
        default_enabled: input.defaultEnabled,
      }, eventTypeSchema, { headers: input.headers });
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'succeeded', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 200 })],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, $4, 'success', $5)`,
        [
          randomBytes(16).toString("hex"),
          actor.systemActor.userId,
          ACTION,
          input.code,
          `system_required=${input.systemRequired};default_enabled=${input.defaultEnabled}`,
        ],
      );
      await client.query("commit");
      return { updated: true };
    } catch (error) {
      const definite = error instanceof MegaBadRequestError || error instanceof MegaConflictError;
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

export async function restoreNotificationEventType(input: {
  readonly headers: Headers;
  readonly operationId: string;
  readonly newOperationId: string;
}): Promise<{ readonly restored: true }> {
  const operation = await getPool().query<{
    recovery_json: { code: string; category: string; description: string; systemRequired: boolean; defaultEnabled: boolean };
  }>(
    `select recovery_json from system_admin_operation where id = $1 and action = $2`,
    [input.operationId, ACTION],
  );
  const row = operation.rows[0];
  if (!row) throw new MegaBadRequestError("Operation not found");
  return updateNotificationEventType({
    headers: input.headers,
    code: row.recovery_json.code,
    category: row.recovery_json.category,
    description: row.recovery_json.description,
    systemRequired: row.recovery_json.systemRequired,
    defaultEnabled: row.recovery_json.defaultEnabled,
    operationId: input.newOperationId,
  }).then(() => ({ restored: true }));
}
