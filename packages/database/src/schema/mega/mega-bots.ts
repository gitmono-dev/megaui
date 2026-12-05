// BOT-01 (ADR-BOT-01): Service Principal bots, 2-slot tokens, short-lived grants,
// and grant-scoped created resources.
import { InferInsertModel, InferSelectModel, sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "../auth/user";
import { createdAtColumn, updatedAtColumn } from "../timestamps";

export const megaBotStatuses = {
  ACTIVE: "active",
  DISABLED: "disabled",
} as const;

export type MegaBotStatus =
  (typeof megaBotStatuses)[keyof typeof megaBotStatuses];

export const megaBotGrantResourceTypes = {
  DOC: "doc",
  CHANNEL: "channel",
} as const;

export type MegaBotGrantResourceType =
  (typeof megaBotGrantResourceTypes)[keyof typeof megaBotGrantResourceTypes];

export const megaBots = pgTable(
  "mega_bots",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    status: text("status").notNull().default(megaBotStatuses.ACTIVE),
    allowedScopes: jsonb("allowed_scopes").$type<string[]>().notNull().default([]),
    allowedPathPrefixes: jsonb("allowed_path_prefixes")
      .$type<string[]>()
      .notNull()
      .default([]),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_bots_slug_uidx").on(table.slug),
    index("mega_bots_status_created_idx").on(table.status, table.createdAt),
    check(
      "mega_bots_status_check",
      sql`${table.status} in ('active', 'disabled')`,
    ),
  ],
);

export const megaBotTokens = pgTable(
  "mega_bot_tokens",
  {
    id: text("id").primaryKey(),
    botId: text("bot_id")
      .notNull()
      .references(() => megaBots.id, { onDelete: "restrict" }),
    label: text("label"),
    tokenPrefix: varchar("token_prefix", { length: 32 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_bot_tokens_token_hash_uidx").on(table.tokenHash),
    index("mega_bot_tokens_bot_revoked_idx").on(table.botId, table.revokedAt),
  ],
);

export const megaBotGrants = pgTable(
  "mega_bot_grants",
  {
    id: text("id").primaryKey(),
    botId: text("bot_id")
      .notNull()
      .references(() => megaBots.id, { onDelete: "restrict" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    label: text("label"),
    grantPrefix: varchar("grant_prefix", { length: 32 }).notNull(),
    grantHash: varchar("grant_hash", { length: 64 }).notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    pathPrefixes: jsonb("path_prefixes").$type<string[]>().notNull().default([]),
    resourceIds: jsonb("resource_ids").$type<string[]>().notNull().default([]),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_bot_grants_grant_hash_uidx").on(table.grantHash),
    index("mega_bot_grants_user_created_idx").on(table.userId, table.createdAt),
    index("mega_bot_grants_bot_revoked_idx").on(table.botId, table.revokedAt),
  ],
);

export const megaBotGrantResources = pgTable(
  "mega_bot_grant_resources",
  {
    id: text("id").primaryKey(),
    grantId: text("grant_id")
      .notNull()
      .references(() => megaBotGrants.id, { onDelete: "cascade" }),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_bot_grant_resources_grant_type_id_uidx").on(
      table.grantId,
      table.resourceType,
      table.resourceId,
    ),
    index("mega_bot_grant_resources_grant_idx").on(table.grantId),
    check(
      "mega_bot_grant_resources_type_check",
      sql`${table.resourceType} in ('doc', 'channel')`,
    ),
  ],
);

export type MegaBot = InferSelectModel<typeof megaBots>;
export type NewMegaBot = InferInsertModel<typeof megaBots>;
export type MegaBotToken = InferSelectModel<typeof megaBotTokens>;
export type NewMegaBotToken = InferInsertModel<typeof megaBotTokens>;
export type MegaBotGrant = InferSelectModel<typeof megaBotGrants>;
export type NewMegaBotGrant = InferInsertModel<typeof megaBotGrants>;
export type MegaBotGrantResource = InferSelectModel<typeof megaBotGrantResources>;
export type NewMegaBotGrantResource = InferInsertModel<typeof megaBotGrantResources>;
