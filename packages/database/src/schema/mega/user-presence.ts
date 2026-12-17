import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "../auth/user";

export const userPresence = pgTable("user_presence", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
}, (table) => [index("user_presence_last_seen_at_idx").on(table.lastSeenAt)]);

export type UserPresence = typeof userPresence.$inferSelect;
export type NewUserPresence = typeof userPresence.$inferInsert;
