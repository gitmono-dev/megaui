// ADM-01: login proof, bootstrap pending rows, seal, session credentials, and email tokens.
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { session } from "../auth/auth";
import { user } from "../auth/user";

export const systemAdminLoginProofMethods = ["feishu", "legacy_verified", "oauth_verified"] as const;

export const systemAdminLoginProof = pgTable("system_admin_login_proof", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  emailNormalized: text("email_normalized").notNull(),
  method: text("method").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("system_admin_login_proof_email_user_idx").on(table.emailNormalized, table.userId),
  check(
    "system_admin_login_proof_method_check",
    sql`${table.method} in ('feishu', 'legacy_verified', 'oauth_verified')`,
  ),
]);

export const systemAdminBootstrap = pgTable("system_admin_bootstrap", {
  emailNormalized: text("email_normalized").primaryKey(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  consumedUserId: text("consumed_user_id").references(() => user.id, { onDelete: "set null" }),
});

export const systemAdminBootstrapSeal = pgTable("system_admin_bootstrap_seal", {
  id: integer("id").primaryKey(),
}, (table) => [
  check("system_admin_bootstrap_seal_id_check", sql`${table.id} = 1`),
]);

export const systemAdminSession = pgTable("system_admin_session", {
  sessionId: text("session_id").primaryKey().references(() => session.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  issuedAt: timestamp("issued_at", { withTimezone: true }).defaultNow().notNull(),
});

export const systemAdminEmailTokenPurposes = ["self_verify", "admin_grant"] as const;
export type SystemAdminEmailTokenPurpose = (typeof systemAdminEmailTokenPurposes)[number];

export const systemAdminEmailToken = pgTable("system_admin_email_token", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  emailNormalized: text("email_normalized").notNull(),
  purpose: text("purpose").$type<SystemAdminEmailTokenPurpose>().notNull().default("self_verify"),
  invitedByUserId: text("invited_by_user_id").references(() => user.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
}, (table) => [
  index("system_admin_email_token_email_user_idx").on(table.emailNormalized, table.userId),
  check(
    "system_admin_email_token_purpose_check",
    sql`${table.purpose} in ('self_verify', 'admin_grant')`,
  ),
]);
