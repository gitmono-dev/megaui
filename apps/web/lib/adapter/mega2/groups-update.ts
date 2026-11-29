import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaBadRequestError, MegaConflictError, MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";
import { z } from "zod";

import { requireSystemCodeAdmin } from "./code-gate";
import { getGroup } from "./groups-read";
import { putCommonResultJson } from "./write-client";

const ACTION = "mega2.group.update";
const groupSchema = z.object({ id: z.union([z.string(), z.number()]).transform(String), name: z.string(), description: z.string().nullable().optional() });

export async function updateMega2Group(input: {
  readonly headers: Headers;
  readonly groupId: string;
  readonly name: string;
  readonly description?: string;
  readonly operationId: string;
}): Promise<{ readonly updated: true }> {
  const name = input.name.trim();
  if (name === "" || Buffer.byteLength(name, "utf8") > 255) {
    throw new MegaBadRequestError("Group name must not be empty or exceed 255 UTF-8 bytes");
  }
  const actor = await requireSystemCodeAdmin(input.headers);
  const fingerprint = createHash("sha256").update(`${input.groupId}\n${name}\n${input.description ?? ""}`).digest("hex");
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
      return { updated: true };
    }

    const previous = await getGroup(input.headers, input.groupId);
    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state, recovery_json)
       values ($1, $2, $3, $4, $5, 'reserved', $6::jsonb)`,
      [
        input.operationId,
        actor.systemActor.userId,
        ACTION,
        input.groupId,
        fingerprint,
        JSON.stringify({ name: previous.name, description: previous.description ?? null }),
      ],
    );
    await client.query("commit");

    try {
      await putCommonResultJson(`/api/v1/admin/groups/${input.groupId}`, {
        name,
        ...(input.description === undefined ? {} : { description: input.description }),
      }, groupSchema, { headers: input.headers });
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'succeeded', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 200 })],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, $4, 'success', 'UPDATE')`,
        [randomBytes(16).toString("hex"), actor.systemActor.userId, ACTION, input.groupId],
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
          JSON.stringify(definite
            ? { http_status: 400, error_code: error instanceof Error ? error.message : "BAD_REQUEST" }
            : { http_status: 504, error_code: "UNKNOWN_OUTCOME" }),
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

export async function restoreMega2Group(input: {
  readonly headers: Headers;
  readonly operationId: string;
  readonly newOperationId: string;
}): Promise<{ readonly restored: true }> {
  const operation = await getPool().query<{ recovery_json: { name: string; description: string | null }; target_ref: string }>(
    `select recovery_json, target_ref from system_admin_operation where id = $1 and action = $2`,
    [input.operationId, ACTION],
  );
  const row = operation.rows[0];
  if (!row) throw new MegaBadRequestError("Operation not found");
  return updateMega2Group({
    headers: input.headers,
    groupId: row.target_ref,
    name: row.recovery_json.name,
    description: row.recovery_json.description ?? undefined,
    operationId: input.newOperationId,
  }).then(() => ({ restored: true }));
}
