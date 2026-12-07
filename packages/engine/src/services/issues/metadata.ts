// megaui-only (issue labels/types/priorities/projects/milestones catalog service)
import { randomUUID } from "node:crypto";
import type {
  IssueLabelItem,
  IssueMetadataCatalog,
  IssueMilestoneItem,
  IssuePriorityItem,
  IssueProjectItem,
  IssueTypeItem,
} from "@megaui/core";
import {
  megaIssueLabels,
  megaIssueMilestoneStates,
  megaIssueMilestones,
  megaIssuePriorityCatalog,
  megaIssueProjectStatuses,
  megaIssueProjects,
  megaIssueStates,
  megaIssueTypes,
  megaIssues,
  type Database,
} from "@megaui/database";
import { asc, eq, ne } from "drizzle-orm";
import { MegaBadRequestError, MegaConflictError, MegaNotFoundError } from "../../errors";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function newMetadataId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function isPgUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current === "object" && current !== null && "code" in current && (current as { code: unknown }).code === "23505") {
      return true;
    }
    current = typeof current === "object" && current !== null && "cause" in current ? (current as { cause: unknown }).cause : undefined;
  }
  return false;
}

function requireName(value: string, field: string, maxLength = 80): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new MegaBadRequestError(`${field} must be between 1 and ${maxLength} characters`);
  }
  return trimmed;
}

function requireColor(value: string | undefined, fallback: string): string {
  if (value === undefined) return fallback;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) {
    throw new MegaBadRequestError("Color must be a 6-digit hex color like #106ba3");
  }
  return trimmed.toLowerCase();
}

function requireKey(value: string, field = "key"): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 48 || /\s/.test(trimmed)) {
    throw new MegaBadRequestError(`${field} must be 1–48 non-whitespace characters`);
  }
  return trimmed;
}

function toLabelItem(row: typeof megaIssueLabels.$inferSelect): IssueLabelItem {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    description: row.description,
    sortOrder: row.sortOrder,
  };
}

function toTypeItem(row: typeof megaIssueTypes.$inferSelect): IssueTypeItem {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    color: row.color,
    description: row.description,
    sortOrder: row.sortOrder,
  };
}

function toPriorityItem(row: typeof megaIssuePriorityCatalog.$inferSelect): IssuePriorityItem {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    color: row.color,
    description: row.description,
    rank: row.rank,
    isDefault: row.isDefault,
  };
}

function toProjectItem(row: typeof megaIssueProjects.$inferSelect): IssueProjectItem {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    description: row.description,
    status: row.status === "archived" ? "archived" : "active",
    sortOrder: row.sortOrder,
  };
}

export interface UpsertLabelInput {
  name: string;
  color?: string;
  description?: string;
  sortOrder?: number;
}

export interface UpsertTypeInput {
  key: string;
  name: string;
  color?: string;
  description?: string;
  sortOrder?: number;
}

export interface UpsertPriorityInput {
  key: string;
  name: string;
  color?: string;
  description?: string;
  rank?: number;
  isDefault?: boolean;
}

export interface UpsertProjectInput {
  name: string;
  color?: string;
  description?: string;
  status?: "active" | "archived";
  sortOrder?: number;
}

export interface UpsertMilestoneInput {
  title: string;
  description?: string;
  dueDate?: string | null;
  state?: "open" | "closed";
}

export function createIssueMetadataService(database: Database) {
  async function listLabels(): Promise<IssueLabelItem[]> {
    const rows = await database
      .select()
      .from(megaIssueLabels)
      .orderBy(asc(megaIssueLabels.sortOrder), asc(megaIssueLabels.name));
    return rows.map(toLabelItem);
  }

  async function createLabel(input: UpsertLabelInput): Promise<IssueLabelItem> {
    const name = requireName(input.name, "Label name");
    const color = requireColor(input.color, "#5c7080");
    const description = (input.description ?? "").trim().slice(0, 240);
    const sortOrder = Number.isInteger(input.sortOrder) ? input.sortOrder! : 0;
    const now = new Date();
    try {
      const [created] = await database
        .insert(megaIssueLabels)
        .values({ id: newMetadataId("ilbl"), name, color, description, sortOrder, createdAt: now, updatedAt: now })
        .returning();
      return toLabelItem(created!);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue label "${name}" already exists`);
      throw error;
    }
  }

  async function updateLabel(id: string, input: Partial<UpsertLabelInput>): Promise<IssueLabelItem> {
    const [existing] = await database.select().from(megaIssueLabels).where(eq(megaIssueLabels.id, id)).limit(1);
    if (!existing) throw new MegaNotFoundError("Issue label", id);
    const name = input.name !== undefined ? requireName(input.name, "Label name") : existing.name;
    const color = input.color !== undefined ? requireColor(input.color, existing.color) : existing.color;
    const description = input.description !== undefined ? input.description.trim().slice(0, 240) : existing.description;
    const sortOrder = input.sortOrder !== undefined && Number.isInteger(input.sortOrder) ? input.sortOrder : existing.sortOrder;
    try {
      const [updated] = await database
        .update(megaIssueLabels)
        .set({ name, color, description, sortOrder, updatedAt: new Date() })
        .where(eq(megaIssueLabels.id, id))
        .returning();
      return toLabelItem(updated!);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue label "${name}" already exists`);
      throw error;
    }
  }

  async function deleteLabel(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await database.delete(megaIssueLabels).where(eq(megaIssueLabels.id, id)).returning({ id: megaIssueLabels.id });
    if (deleted.length === 0) throw new MegaNotFoundError("Issue label", id);
    return { deleted: true, id };
  }

  async function listTypes(): Promise<IssueTypeItem[]> {
    const rows = await database
      .select()
      .from(megaIssueTypes)
      .orderBy(asc(megaIssueTypes.sortOrder), asc(megaIssueTypes.name));
    return rows.map(toTypeItem);
  }

  async function createType(input: UpsertTypeInput): Promise<IssueTypeItem> {
    const key = requireKey(input.key, "Type key");
    const name = requireName(input.name, "Type name");
    const color = requireColor(input.color, "#106ba3");
    const description = (input.description ?? "").trim().slice(0, 240);
    const sortOrder = Number.isInteger(input.sortOrder) ? input.sortOrder! : 0;
    const now = new Date();
    try {
      const [created] = await database
        .insert(megaIssueTypes)
        .values({ id: newMetadataId("ityp"), key, name, color, description, sortOrder, createdAt: now, updatedAt: now })
        .returning();
      return toTypeItem(created!);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue type "${key}" already exists`);
      throw error;
    }
  }

  async function updateType(id: string, input: Partial<UpsertTypeInput>): Promise<IssueTypeItem> {
    const [existing] = await database.select().from(megaIssueTypes).where(eq(megaIssueTypes.id, id)).limit(1);
    if (!existing) throw new MegaNotFoundError("Issue type", id);
    const key = input.key !== undefined ? requireKey(input.key, "Type key") : existing.key;
    const name = input.name !== undefined ? requireName(input.name, "Type name") : existing.name;
    const color = input.color !== undefined ? requireColor(input.color, existing.color) : existing.color;
    const description = input.description !== undefined ? input.description.trim().slice(0, 240) : existing.description;
    const sortOrder = input.sortOrder !== undefined && Number.isInteger(input.sortOrder) ? input.sortOrder : existing.sortOrder;
    try {
      const [updated] = await database
        .update(megaIssueTypes)
        .set({ key, name, color, description, sortOrder, updatedAt: new Date() })
        .where(eq(megaIssueTypes.id, id))
        .returning();
      return toTypeItem(updated!);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue type "${key}" already exists`);
      throw error;
    }
  }

  async function deleteType(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await database.delete(megaIssueTypes).where(eq(megaIssueTypes.id, id)).returning({ id: megaIssueTypes.id });
    if (deleted.length === 0) throw new MegaNotFoundError("Issue type", id);
    return { deleted: true, id };
  }

  async function listPriorities(): Promise<IssuePriorityItem[]> {
    const rows = await database
      .select()
      .from(megaIssuePriorityCatalog)
      .orderBy(asc(megaIssuePriorityCatalog.rank), asc(megaIssuePriorityCatalog.key));
    return rows.map(toPriorityItem);
  }

  async function createPriority(input: UpsertPriorityInput): Promise<IssuePriorityItem> {
    const key = requireKey(input.key, "Priority key");
    const name = requireName(input.name, "Priority name");
    const color = requireColor(input.color, "#5c7080");
    const description = (input.description ?? "").trim().slice(0, 240);
    const rank = Number.isInteger(input.rank) ? input.rank! : 2;
    const isDefault = Boolean(input.isDefault);
    const now = new Date();
    try {
      return await database.transaction(async (tx) => {
        if (isDefault) {
          await tx.update(megaIssuePriorityCatalog).set({ isDefault: false, updatedAt: now });
        }
        const [created] = await tx
          .insert(megaIssuePriorityCatalog)
          .values({ id: newMetadataId("ipri"), key, name, color, description, rank, isDefault, createdAt: now, updatedAt: now })
          .returning();
        return toPriorityItem(created!);
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue priority "${key}" already exists`);
      throw error;
    }
  }

  async function updatePriority(id: string, input: Partial<UpsertPriorityInput>): Promise<IssuePriorityItem> {
    const [existing] = await database.select().from(megaIssuePriorityCatalog).where(eq(megaIssuePriorityCatalog.id, id)).limit(1);
    if (!existing) throw new MegaNotFoundError("Issue priority", id);
    const key = input.key !== undefined ? requireKey(input.key, "Priority key") : existing.key;
    const name = input.name !== undefined ? requireName(input.name, "Priority name") : existing.name;
    const color = input.color !== undefined ? requireColor(input.color, existing.color) : existing.color;
    const description = input.description !== undefined ? input.description.trim().slice(0, 240) : existing.description;
    const rank = input.rank !== undefined && Number.isInteger(input.rank) ? input.rank : existing.rank;
    const isDefault = input.isDefault !== undefined ? input.isDefault : existing.isDefault;
    const now = new Date();
    try {
      return await database.transaction(async (tx) => {
        if (isDefault) {
          await tx
            .update(megaIssuePriorityCatalog)
            .set({ isDefault: false, updatedAt: now })
            .where(ne(megaIssuePriorityCatalog.id, id));
        }
        const [updated] = await tx
          .update(megaIssuePriorityCatalog)
          .set({ key, name, color, description, rank, isDefault, updatedAt: now })
          .where(eq(megaIssuePriorityCatalog.id, id))
          .returning();
        return toPriorityItem(updated!);
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue priority "${key}" already exists`);
      throw error;
    }
  }

  async function deletePriority(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await database.delete(megaIssuePriorityCatalog).where(eq(megaIssuePriorityCatalog.id, id)).returning({ id: megaIssuePriorityCatalog.id });
    if (deleted.length === 0) throw new MegaNotFoundError("Issue priority", id);
    return { deleted: true, id };
  }

  async function listProjects(): Promise<IssueProjectItem[]> {
    const rows = await database
      .select()
      .from(megaIssueProjects)
      .orderBy(asc(megaIssueProjects.sortOrder), asc(megaIssueProjects.name));
    return rows.map(toProjectItem);
  }

  async function createProject(input: UpsertProjectInput): Promise<IssueProjectItem> {
    const name = requireName(input.name, "Project name");
    const color = requireColor(input.color, "#106ba3");
    const description = (input.description ?? "").trim().slice(0, 240);
    const status = input.status ?? "active";
    if (!megaIssueProjectStatuses.includes(status)) throw new MegaBadRequestError("Invalid project status");
    const sortOrder = Number.isInteger(input.sortOrder) ? input.sortOrder! : 0;
    const now = new Date();
    try {
      const [created] = await database
        .insert(megaIssueProjects)
        .values({ id: newMetadataId("iprj"), name, color, description, status, sortOrder, createdAt: now, updatedAt: now })
        .returning();
      return toProjectItem(created!);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue project "${name}" already exists`);
      throw error;
    }
  }

  async function updateProject(id: string, input: Partial<UpsertProjectInput>): Promise<IssueProjectItem> {
    const [existing] = await database.select().from(megaIssueProjects).where(eq(megaIssueProjects.id, id)).limit(1);
    if (!existing) throw new MegaNotFoundError("Issue project", id);
    const name = input.name !== undefined ? requireName(input.name, "Project name") : existing.name;
    const color = input.color !== undefined ? requireColor(input.color, existing.color) : existing.color;
    const description = input.description !== undefined ? input.description.trim().slice(0, 240) : existing.description;
    const status = input.status ?? existing.status;
    if (!megaIssueProjectStatuses.includes(status)) throw new MegaBadRequestError("Invalid project status");
    const sortOrder = input.sortOrder !== undefined && Number.isInteger(input.sortOrder) ? input.sortOrder : existing.sortOrder;
    try {
      const [updated] = await database
        .update(megaIssueProjects)
        .set({ name, color, description, status, sortOrder, updatedAt: new Date() })
        .where(eq(megaIssueProjects.id, id))
        .returning();
      return toProjectItem(updated!);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Issue project "${name}" already exists`);
      throw error;
    }
  }

  async function deleteProject(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await database.delete(megaIssueProjects).where(eq(megaIssueProjects.id, id)).returning({ id: megaIssueProjects.id });
    if (deleted.length === 0) throw new MegaNotFoundError("Issue project", id);
    return { deleted: true, id };
  }

  async function listMilestones(): Promise<IssueMilestoneItem[]> {
    const [rows, issueRows] = await Promise.all([
      database
        .select()
        .from(megaIssueMilestones)
        .orderBy(asc(megaIssueMilestones.state), asc(megaIssueMilestones.title)),
      database
        .select({ state: megaIssues.state, milestone: megaIssues.milestone })
        .from(megaIssues),
    ]);
    const countsByTitle = new Map<string, { open: number; closed: number }>();
    for (const row of issueRows) {
      const ms = row.milestone as { title?: unknown } | null;
      const title = ms && typeof ms.title === "string" ? ms.title.trim() : "";
      if (!title) continue;
      const current = countsByTitle.get(title) ?? { open: 0, closed: 0 };
      if (row.state === megaIssueStates.CLOSED) current.closed += 1;
      else current.open += 1;
      countsByTitle.set(title, current);
    }
    return rows.map((row) => {
      const counts = countsByTitle.get(row.title) ?? { open: 0, closed: 0 };
      const total = counts.open + counts.closed;
      return {
        id: row.id,
        title: row.title,
        description: row.description,
        dueDate: row.dueDate,
        state: row.state === "closed" ? "closed" : "open",
        openIssueCount: counts.open,
        closedIssueCount: counts.closed,
        progress: total > 0 ? Math.round((counts.closed / total) * 100) : 0,
      };
    });
  }

  async function createMilestone(input: UpsertMilestoneInput): Promise<IssueMilestoneItem> {
    const title = requireName(input.title, "Milestone title");
    const description = (input.description ?? "").trim().slice(0, 240);
    const dueDate = input.dueDate ? input.dueDate.trim().slice(0, 32) : null;
    const state = input.state ?? "open";
    if (!megaIssueMilestoneStates.includes(state)) throw new MegaBadRequestError("Invalid milestone state");
    const now = new Date();
    try {
      const [created] = await database
        .insert(megaIssueMilestones)
        .values({ id: newMetadataId("imil"), title, description, dueDate, state, createdAt: now, updatedAt: now })
        .returning();
      return {
        id: created!.id,
        title: created!.title,
        description: created!.description,
        dueDate: created!.dueDate,
        state: created!.state === "closed" ? "closed" : "open",
        openIssueCount: 0,
        closedIssueCount: 0,
        progress: 0,
      };
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Milestone "${title}" already exists`);
      throw error;
    }
  }

  async function updateMilestone(id: string, input: Partial<UpsertMilestoneInput>): Promise<IssueMilestoneItem> {
    const [existing] = await database.select().from(megaIssueMilestones).where(eq(megaIssueMilestones.id, id)).limit(1);
    if (!existing) throw new MegaNotFoundError("Issue milestone", id);
    const title = input.title !== undefined ? requireName(input.title, "Milestone title") : existing.title;
    const description = input.description !== undefined ? input.description.trim().slice(0, 240) : existing.description;
    const dueDate = input.dueDate !== undefined ? (input.dueDate ? input.dueDate.trim().slice(0, 32) : null) : existing.dueDate;
    const state = input.state ?? existing.state;
    if (!megaIssueMilestoneStates.includes(state)) throw new MegaBadRequestError("Invalid milestone state");
    try {
      const [updated] = await database
        .update(megaIssueMilestones)
        .set({ title, description, dueDate, state, updatedAt: new Date() })
        .where(eq(megaIssueMilestones.id, id))
        .returning();
      const all = await listMilestones();
      return all.find((item) => item.id === updated!.id)!;
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaConflictError(`Milestone "${title}" already exists`);
      throw error;
    }
  }

  async function deleteMilestone(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await database.delete(megaIssueMilestones).where(eq(megaIssueMilestones.id, id)).returning({ id: megaIssueMilestones.id });
    if (deleted.length === 0) throw new MegaNotFoundError("Issue milestone", id);
    return { deleted: true, id };
  }

  async function listAll(): Promise<IssueMetadataCatalog> {
    const [labels, types, priorities, projects, milestones] = await Promise.all([
      listLabels(),
      listTypes(),
      listPriorities(),
      listProjects(),
      listMilestones(),
    ]);
    return { labels, types, priorities, projects, milestones };
  }

  return {
    listAll,
    listLabels,
    createLabel,
    updateLabel,
    deleteLabel,
    listTypes,
    createType,
    updateType,
    deleteType,
    listPriorities,
    createPriority,
    updatePriority,
    deletePriority,
    listProjects,
    createProject,
    updateProject,
    deleteProject,
    listMilestones,
    createMilestone,
    updateMilestone,
    deleteMilestone,
  };
}

export type IssueMetadataService = ReturnType<typeof createIssueMetadataService>;
