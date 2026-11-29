// ADM-17: system-admin audit rows and upstream operation state.
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const systemAdminAuditResults = ["success", "rejected", "upstream_failed", "unknown"] as const;
export const systemAdminOperationStates = ["reserved", "succeeded", "failed", "unknown"] as const;

export const systemAdminAudit = pgTable("system_admin_audit", {
  id: text("id").primaryKey(),
  actorUserId: text("actor_user_id").notNull(),
  actorKind: text("actor_kind").notNull(),
  action: text("action").notNull(),
  targetUserId: text("target_user_id"),
  targetRef: text("target_ref"),
  result: text("result").notNull(),
  reasonCode: text("reason_code"),
  requestId: text("request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("system_admin_audit_created_id_idx").on(table.createdAt, table.id),
  check(
    "system_admin_audit_result_check",
    sql`${table.result} in ('success', 'rejected', 'upstream_failed', 'unknown')`,
  ),
]);

export const systemAdminOperation = pgTable("system_admin_operation", {
  id: text("id").primaryKey(),
  actorUserId: text("actor_user_id").notNull(),
  action: text("action").notNull(),
  targetRef: text("target_ref"),
  requestFingerprint: text("request_fingerprint").notNull(),
  state: text("state").notNull(),
  recoveryJson: jsonb("recovery_json"),
  resultJson: jsonb("result_json"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("system_admin_operation_created_id_idx").on(table.createdAt, table.id),
  check(
    "system_admin_operation_state_check",
    sql`${table.state} in ('reserved', 'succeeded', 'failed', 'unknown')`,
  ),
]);
