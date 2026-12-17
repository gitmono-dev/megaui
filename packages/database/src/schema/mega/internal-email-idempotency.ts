import { pgTable, text } from "drizzle-orm/pg-core";

export const internalEmailIdempotency = pgTable("internal_email_idempotency", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  state: text("state").notNull(),
});

export type InternalEmailIdempotency = typeof internalEmailIdempotency.$inferSelect;
export type NewInternalEmailIdempotency = typeof internalEmailIdempotency.$inferInsert;
