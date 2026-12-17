import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const internalEmailIdempotency = pgTable("internal_email_idempotency", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  state: text("state").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  provider: text("provider").notNull(),
  attemptCount: integer("attempt_count").notNull(),
  ownerId: text("owner_id"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type InternalEmailIdempotency = typeof internalEmailIdempotency.$inferSelect;
export type NewInternalEmailIdempotency = typeof internalEmailIdempotency.$inferInsert;
