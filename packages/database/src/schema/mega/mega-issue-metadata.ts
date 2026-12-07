import { InferInsertModel, InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createdAtColumn, updatedAtColumn } from "../timestamps";

export const megaIssueProjectStatuses = ["active", "archived"] as const;
export type MegaIssueProjectStatus = (typeof megaIssueProjectStatuses)[number];

export const megaIssueMilestoneStates = ["open", "closed"] as const;
export type MegaIssueMilestoneState = (typeof megaIssueMilestoneStates)[number];

/** Admin-managed issue label catalog. */
export const megaIssueLabels = pgTable(
  "mega_issue_labels",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#5c7080"),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_issue_labels_name_uidx").on(table.name),
    index("mega_issue_labels_sort_idx").on(table.sortOrder, table.name),
  ],
);

/** Admin-managed issue type catalog (default: task, bug, feature). */
export const megaIssueTypes = pgTable(
  "mega_issue_types",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#106ba3"),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_issue_types_key_uidx").on(table.key),
    index("mega_issue_types_sort_idx").on(table.sortOrder, table.name),
  ],
);

/** Admin-managed issue priority catalog (default: P0..P4). */
export const megaIssuePriorityCatalog = pgTable(
  "mega_issue_priorities",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#5c7080"),
    description: text("description").notNull().default(""),
    rank: integer("rank").notNull().default(2),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_issue_priorities_key_uidx").on(table.key),
    index("mega_issue_priorities_rank_idx").on(table.rank, table.key),
  ],
);

/** Admin-managed issue project catalog. */
export const megaIssueProjects = pgTable(
  "mega_issue_projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#106ba3"),
    description: text("description").notNull().default(""),
    status: text("status").$type<MegaIssueProjectStatus>().notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_issue_projects_name_uidx").on(table.name),
    index("mega_issue_projects_sort_idx").on(table.sortOrder, table.name),
    check("mega_issue_projects_status_check", sql`${table.status} in ('active', 'archived')`),
  ],
);

/** Admin-managed issue milestone catalog. */
export const megaIssueMilestones = pgTable(
  "mega_issue_milestones",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    dueDate: text("due_date"),
    state: text("state").$type<MegaIssueMilestoneState>().notNull().default("open"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("mega_issue_milestones_title_uidx").on(table.title),
    index("mega_issue_milestones_state_idx").on(table.state, table.title),
    check("mega_issue_milestones_state_check", sql`${table.state} in ('open', 'closed')`),
  ],
);

export type MegaIssueLabelRow = InferSelectModel<typeof megaIssueLabels>;
export type NewMegaIssueLabelRow = InferInsertModel<typeof megaIssueLabels>;
export type MegaIssueTypeRow = InferSelectModel<typeof megaIssueTypes>;
export type NewMegaIssueTypeRow = InferInsertModel<typeof megaIssueTypes>;
export type MegaIssuePriorityRow = InferSelectModel<typeof megaIssuePriorityCatalog>;
export type NewMegaIssuePriorityRow = InferInsertModel<typeof megaIssuePriorityCatalog>;
export type MegaIssueProjectRow = InferSelectModel<typeof megaIssueProjects>;
export type NewMegaIssueProjectRow = InferInsertModel<typeof megaIssueProjects>;
export type MegaIssueMilestoneRow = InferSelectModel<typeof megaIssueMilestones>;
export type NewMegaIssueMilestoneRow = InferInsertModel<typeof megaIssueMilestones>;
