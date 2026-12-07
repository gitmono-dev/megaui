import { randomBytes } from "node:crypto";
import { getDb, getPool } from "@megaui/database";
import { createIssueMetadataService, MegaNotFoundError, MegaUnauthorizedError } from "@megaui/engine";
import { z } from "zod";

import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { registerMegaRoute } from "../dispatch";
import { invalidRoute, only, segmentText } from "./shared";

const hexColorSchema = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex value like #106ba3");

const createLabelSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: hexColorSchema.optional(),
  description: z.string().max(240).optional(),
  sortOrder: z.number().int().optional(),
}).strict();

const updateLabelSchema = createLabelSchema.partial().strict();

const createTypeSchema = z.object({
  key: z.string().trim().min(1).max(48).regex(/^\S+$/),
  name: z.string().trim().min(1).max(80),
  color: hexColorSchema.optional(),
  description: z.string().max(240).optional(),
  sortOrder: z.number().int().optional(),
}).strict();

const updateTypeSchema = createTypeSchema.partial().strict();

const createPrioritySchema = z.object({
  key: z.string().trim().min(1).max(48).regex(/^\S+$/),
  name: z.string().trim().min(1).max(80),
  color: hexColorSchema.optional(),
  description: z.string().max(240).optional(),
  rank: z.number().int().min(0).max(99).optional(),
  isDefault: z.boolean().optional(),
}).strict();

const updatePrioritySchema = createPrioritySchema.partial().strict();

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: hexColorSchema.optional(),
  description: z.string().max(240).optional(),
  status: z.enum(["active", "archived"]).optional(),
  sortOrder: z.number().int().optional(),
}).strict();

const updateProjectSchema = createProjectSchema.partial().strict();

const createMilestoneSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().max(240).optional(),
  dueDate: z.string().trim().max(32).nullable().optional(),
  state: z.enum(["open", "closed"]).optional(),
}).strict();

const updateMilestoneSchema = createMilestoneSchema.partial().strict();

const ALLOWED_KINDS = new Set(["labels", "types", "priorities", "projects", "milestones"]);

function assertNoNonHumanCredentialHeaders(headers: Headers): void {
  if (
    headers.get("authorization") ||
    headers.get("x-mega-bot-grant") ||
    headers.get("x-mega-service-assertion")
  ) {
    throw new MegaUnauthorizedError(
      "Non-human credential headers are not permitted on system-admin issue metadata endpoints",
    );
  }
}

async function recordIssueMetadataAudit(input: {
  actorUserId: string;
  action: string;
  targetRef: string;
}): Promise<void> {
  await getPool().query(
    `insert into system_admin_audit
       (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
     values ($1, $2, 'user', $3, $4, 'success', 'OK')`,
    [randomBytes(16).toString("hex"), input.actorUserId, input.action, input.targetRef],
  );
}

function getMetadataService() {
  return createIssueMetadataService(getDb());
}

registerMegaRoute({
  match: (method, segments) =>
    method === "GET" && only(segments, ["system-admin", "issue-metadata"]),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    await requireSystemAdmin(context.headers);
    return getMetadataService().listAll();
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" &&
    segments.length === 3 &&
    segments[0] === "system-admin" &&
    segments[1] === "issue-metadata" &&
    ALLOWED_KINDS.has(segments[2] ?? ""),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const kind = segmentText(context.segments[2]);
    const service = getMetadataService();
    const raw = context.body ?? {};

    if (kind === "labels") {
      const created = await service.createLabel(createLabelSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.labels.created", targetRef: created.id });
      return created;
    }
    if (kind === "types") {
      const created = await service.createType(createTypeSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.types.created", targetRef: created.id });
      return created;
    }
    if (kind === "priorities") {
      const created = await service.createPriority(createPrioritySchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.priorities.created", targetRef: created.id });
      return created;
    }
    if (kind === "projects") {
      const created = await service.createProject(createProjectSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.projects.created", targetRef: created.id });
      return created;
    }
    if (kind === "milestones") {
      const created = await service.createMilestone(createMilestoneSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.milestones.created", targetRef: created.id });
      return created;
    }
    throw invalidRoute(context.segments);
  },
});

registerMegaRoute({
  match: (method, segments) =>
    (method === "PATCH" || method === "DELETE") &&
    segments.length === 4 &&
    segments[0] === "system-admin" &&
    segments[1] === "issue-metadata" &&
    ALLOWED_KINDS.has(segments[2] ?? ""),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const kind = segmentText(context.segments[2]);
    const id = segmentText(context.segments[3]);
    if (!id) throw new MegaNotFoundError("Issue metadata", "");
    const service = getMetadataService();

    if (context.method === "DELETE") {
      let result: { deleted: true; id: string };
      if (kind === "labels") result = await service.deleteLabel(id);
      else if (kind === "types") result = await service.deleteType(id);
      else if (kind === "priorities") result = await service.deletePriority(id);
      else if (kind === "projects") result = await service.deleteProject(id);
      else if (kind === "milestones") result = await service.deleteMilestone(id);
      else throw invalidRoute(context.segments);
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: `issue_metadata.${kind}.deleted`, targetRef: id });
      return result;
    }

    const raw = context.body ?? {};
    if (kind === "labels") {
      const updated = await service.updateLabel(id, updateLabelSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.labels.updated", targetRef: id });
      return updated;
    }
    if (kind === "types") {
      const updated = await service.updateType(id, updateTypeSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.types.updated", targetRef: id });
      return updated;
    }
    if (kind === "priorities") {
      const updated = await service.updatePriority(id, updatePrioritySchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.priorities.updated", targetRef: id });
      return updated;
    }
    if (kind === "projects") {
      const updated = await service.updateProject(id, updateProjectSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.projects.updated", targetRef: id });
      return updated;
    }
    if (kind === "milestones") {
      const updated = await service.updateMilestone(id, updateMilestoneSchema.parse(raw));
      await recordIssueMetadataAudit({ actorUserId: actor.userId, action: "issue_metadata.milestones.updated", targetRef: id });
      return updated;
    }
    throw invalidRoute(context.segments);
  },
});
