import { createHash, randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import { MegaBadRequestError, MegaConflictError, MegaStableConflictError, MEGA_ERROR_CODES, MegaUpstreamUnknownError } from "@megaui/engine";

import { requireSystemCodeAdmin } from "./code-gate";
import { postCommonResultVoid } from "./write-client";

const CREATE_ACTION = "mega2.group.create";

function utf8Length(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

export async function createMega2Group(input: {
  readonly headers: Headers;
  readonly name: string;
  readonly description?: string;
  readonly operationId: string;
}): Promise<{ readonly created: true }> {
  const name = input.name.trim();
  if (name === "" || utf8Length(name) > 255) {
    throw new MegaBadRequestError("Group name must not be empty or exceed 255 UTF-8 bytes");
  }
  const actor = await requireSystemCodeAdmin(input.headers);
  const fingerprint = createHash("sha256").update(`${name}\n${input.description ?? ""}`).digest("hex");
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [814021]);
    const existing = await client.query<{ state: string; result_json: unknown; request_fingerprint: string }>(
      `select state, result_json, request_fingerprint from system_admin_operation where id = $1`,
      [input.operationId],
    );
    if ((existing.rowCount ?? 0) === 1) {
      const row = existing.rows[0]!;
      await client.query("rollback");
      if (row.request_fingerprint !== fingerprint) {
        throw new MegaStableConflictError(MEGA_ERROR_CODES.OPERATION_MISMATCH);
      }
      if (row.state === "unknown" || row.state === "reserved") {
        throw new MegaStableConflictError(MEGA_ERROR_CODES.UNKNOWN_OUTCOME);
      }
      return { created: true };
    }

    await client.query(
      `insert into system_admin_operation
         (id, actor_user_id, action, target_ref, request_fingerprint, state)
       values ($1, $2, $3, $4, $5, 'reserved')`,
      [input.operationId, actor.systemActor.userId, CREATE_ACTION, name, fingerprint],
    );
    await client.query("commit");

    try {
      await postCommonResultVoid("/api/v1/admin/groups", {
        name,
        ...(input.description === undefined ? {} : { description: input.description }),
      }, { headers: input.headers });
      await client.query("begin");
      await client.query(
        `update system_admin_operation set state = 'succeeded', result_json = $2::jsonb where id = $1`,
        [input.operationId, JSON.stringify({ http_status: 200 })],
      );
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values ($1, $2, 'user', $3, $4, 'success', 'CREATE')`,
        [randomBytes(16).toString("hex"), actor.systemActor.userId, CREATE_ACTION, name],
      );
      await client.query("commit");
      return { created: true };
    } catch (error) {
      const definite = error instanceof MegaBadRequestError || error instanceof MegaStableConflictError || error instanceof MegaConflictError;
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
