import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const internalEmailIdempotency = pgTable("internal_email_idempotency", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  state: text("state").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  provider: text("provider").notNull(),
  attemptCount: integer("attempt_count").notNull(),
  ownerId: text("owner_id"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  firstSubmittedAt: timestamp("first_submitted_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
}, (table) => [
  index("internal_email_idempotency_sweep_idx").on(table.expiresAt)
    .where(sql`${table.state} IN ('succeeded', 'failed') AND ${table.expiresAt} IS NOT NULL`),
]);

export type InternalEmailIdempotency = typeof internalEmailIdempotency.$inferSelect;
export type NewInternalEmailIdempotency = typeof internalEmailIdempotency.$inferInsert;
