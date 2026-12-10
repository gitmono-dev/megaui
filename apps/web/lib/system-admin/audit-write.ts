// megaui-only: best-effort `system_admin_audit` rows for admin actions whose source of
// truth is Mega2. The Mega2 change has already happened (or definitely failed) when the
// row is written, so a failed write must not turn the response into an error that hides
// what Mega2 did: it is logged under a stable key instead, never with row contents.
import { randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";
import {
  MegaBadRequestError,
  MegaConflictError,
  MegaForbiddenError,
  MegaNotFoundError,
  MegaStableConflictError,
  MegaUnauthorizedError,
} from "@megaui/engine";

export type SystemAdminAuditResult = "success" | "rejected" | "upstream_failed" | "unknown";

export const SYSTEM_ADMIN_AUDIT_WRITE_FAILED = "SYSTEM_ADMIN_AUDIT_WRITE_FAILED";

export interface SystemAdminAuditEntry {
  readonly actorUserId: string;
  readonly action: string;
  readonly targetUserId?: string | null;
  readonly targetRef?: string | null;
  readonly result: SystemAdminAuditResult;
  readonly reasonCode: string;
}

export async function writeSystemAdminAudit(entry: SystemAdminAuditEntry): Promise<void> {
  try {
    await getPool().query(
      `insert into system_admin_audit
         (id, actor_user_id, actor_kind, action, target_user_id, target_ref, result, reason_code)
       values ($1, $2, 'user', $3, $4, $5, $6, $7)`,
      [
        randomBytes(16).toString("hex"),
        entry.actorUserId,
        entry.action,
        entry.targetUserId ?? null,
        entry.targetRef ?? null,
        entry.result,
        entry.reasonCode.slice(0, 200),
      ],
    );
  } catch {
    console.error(SYSTEM_ADMIN_AUDIT_WRITE_FAILED);
  }
}

/**
 * The audit outcome of a Mega2 call that threw: a refusal Mega2 (or input validation)
 * decided is `rejected`; an unavailable or failing Mega2 is `upstream_failed`.
 */
export function auditOutcomeOfError(error: unknown): {
  readonly result: Exclude<SystemAdminAuditResult, "success">;
  readonly reasonCode: string;
} {
  const name = error instanceof Error ? error.name : "";
  if (name === "Mega2CedarConflictError") return { result: "rejected", reasonCode: "MEGA2_CEDAR_CONFLICT" };
  if (name === "Mega2CedarRejectedError") return { result: "rejected", reasonCode: "MEGA2_CEDAR_REJECTED" };
  if (name === "Mega2UnavailableError") return { result: "upstream_failed", reasonCode: "MEGA2_UNAVAILABLE" };
  if (error instanceof MegaConflictError || error instanceof MegaStableConflictError) {
    return { result: "rejected", reasonCode: "MEGA2_CONFLICT" };
  }
  if (error instanceof MegaUnauthorizedError) return { result: "rejected", reasonCode: "MEGA2_UNAUTHORIZED" };
  if (error instanceof MegaForbiddenError) return { result: "rejected", reasonCode: "MEGA2_FORBIDDEN" };
  if (error instanceof MegaNotFoundError) return { result: "rejected", reasonCode: "MEGA2_NOT_FOUND" };
  if (error instanceof MegaBadRequestError) return { result: "rejected", reasonCode: "MEGA2_BAD_REQUEST" };
  return { result: "upstream_failed", reasonCode: "MEGA2_ERROR" };
}
