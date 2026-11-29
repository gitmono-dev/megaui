import { z } from "zod";

import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";
import { readCodeAdmins } from "../mega2/code-gate";
import { createMega2Group } from "../mega2/groups-create";
import { listNotificationEventTypes } from "../mega2/notification-event-types-read";
import { readPushQueue } from "../mega2/push-queue-read";
import { retryOrionTaskForSystemAdmin } from "../orion-admin-retry";
import { createOrionTaskForSystemAdmin } from "../orion-admin-create";
import { followOrionLogsForSystemAdmin } from "../orion-admin-logs";
import { getOrionTaskForSystemAdmin } from "../orion-admin-get";
import { cancelPushQueueItem } from "../mega2/push-queue-cancel";
import { clearPushQueueHardStop } from "../mega2/push-queue-hard-stop";
import { compensatePushQueueAction, runPushQueueAction } from "../mega2/push-queue-run";
import { restoreNotificationEventType, updateNotificationEventType } from "../mega2/notification-event-types-update";
import { removeMega2GroupMember } from "../mega2/group-member-remove";
import { addMega2GroupMembers } from "../mega2/group-members-add";
import { deleteMega2Group } from "../mega2/groups-delete";
import { restoreMega2Group, updateMega2Group } from "../mega2/groups-update";
import { getGroup, getUserGroups, listGroupMembers, listGroups } from "../mega2/groups-read";

const paginationSchema = z.object({
  pagination: z.object({
    page: z.number().int().min(1),
    per_page: z.number().int().min(1).max(100),
  }).strict(),
  additional: z.record(z.string(), z.unknown()).default({}),
}).strict();

function pagination(body: unknown): { page: number; per_page: number } {
  return paginationSchema.parse(body ?? {}).pagination;
}

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "code-admins"]),
  handle: async (context) => readCodeAdmins(context.headers),
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "groups", "list"]),
  handle: async (context) => listGroups(context.headers, pagination(context.body)),
});

registerMegaRoute({
  match: (method, segments) => method === "PUT"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "groups"
    && segments[3] === "update",
  handle: async (context) => {
    const body = z.object({
      name: z.string(),
      description: z.string().optional(),
      operationId: z.string().uuid(),
    }).strict().parse(context.body);
    return updateMega2Group({ headers: context.headers, groupId: context.segments[2] ?? "", ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "groups", "restore"]),
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid(), newOperationId: z.string().uuid() }).strict().parse(context.body);
    return restoreMega2Group({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "groups"
    && segments[3] === "members-add",
  handle: async (context) => {
    const body = z.object({
      usernames: z.array(z.string()).min(1).max(100),
      operationId: z.string().uuid(),
    }).strict().parse(context.body);
    return addMega2GroupMembers({ headers: context.headers, groupId: context.segments[2] ?? "", ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && segments.length === 5
    && segments[0] === "system-admin"
    && segments[1] === "orion"
    && segments[2] === "tasks"
    && segments[4] === "retry",
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid() }).strict().parse(context.body);
    return retryOrionTaskForSystemAdmin({ headers: context.headers, taskId: context.segments[3] ?? "", ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "orion", "tasks", "create"]),
  handle: async (context) => {
    const body = z.object({
      targets: z.array(z.string()).min(1),
      operationId: z.string().uuid(),
    }).strict().parse(context.body);
    return createOrionTaskForSystemAdmin({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "GET"
    && segments.length === 5
    && segments[0] === "system-admin"
    && segments[1] === "orion"
    && segments[2] === "attempts"
    && segments[4] === "logs",
  handle: async (context) => {
    const response = await followOrionLogsForSystemAdmin({
      headers: context.headers,
      attemptId: context.segments[3] ?? "",
      after: context.searchParams.get("after") ?? undefined,
    });
    return response;
  },
});

registerMegaRoute({
  match: (method, segments) => method === "GET"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "orion"
    && segments[2] === "tasks",
  handle: async (context) => getOrionTaskForSystemAdmin(context.headers, context.segments[3] ?? ""),
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && segments.length === 5
    && segments[0] === "system-admin"
    && segments[1] === "push-queue"
    && segments[3] === "cancel",
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid() }).strict().parse(context.body);
    return cancelPushQueueItem({ headers: context.headers, id: context.segments[4] ?? "", ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "push-queue", "clear-hard-stop"]),
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid() }).strict().parse(context.body);
    return clearPushQueueHardStop({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "push-queue", "run"]),
  handle: async (context) => {
    const body = z.object({
      action: z.enum(["pause", "resume"]),
      operationId: z.string().uuid(),
    }).strict().parse(context.body);
    return runPushQueueAction({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "push-queue", "compensate"]),
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid(), newOperationId: z.string().uuid() }).strict().parse(context.body);
    return compensatePushQueueAction({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "push-queue"]),
  handle: async (context) => readPushQueue(context.headers),
});

registerMegaRoute({
  match: (method, segments) => method === "PUT"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "notification-event-types",
  handle: async (context) => {
    const body = z.object({
      category: z.string(),
      description: z.string(),
      systemRequired: z.boolean(),
      defaultEnabled: z.boolean(),
      operationId: z.string().uuid(),
    }).strict().parse(context.body);
    return updateNotificationEventType({ headers: context.headers, code: context.segments[2] ?? "", ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "notification-event-types", "restore"]),
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid(), newOperationId: z.string().uuid() }).strict().parse(context.body);
    return restoreNotificationEventType({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "notification-event-types"]),
  handle: async (context) => listNotificationEventTypes(context.headers),
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE"
    && segments.length === 5
    && segments[0] === "system-admin"
    && segments[1] === "groups"
    && segments[3] === "members",
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid() }).strict().parse(context.body);
    return removeMega2GroupMember({
      headers: context.headers,
      groupId: context.segments[2] ?? "",
      username: context.segments[4] ?? "",
      ...body,
    });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "groups"
    && segments[3] === "delete",
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid() }).strict().parse(context.body);
    return deleteMega2Group({ headers: context.headers, groupId: context.segments[2] ?? "", ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "groups", "create"]),
  handle: async (context) => {
    const body = z.object({
      name: z.string(),
      description: z.string().optional(),
      operationId: z.string().uuid(),
    }).strict().parse(context.body);
    return createMega2Group({ headers: context.headers, ...body });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "GET"
    && segments.length === 3
    && segments[0] === "system-admin"
    && segments[1] === "groups",
  handle: async (context) => getGroup(context.headers, context.segments[2] ?? ""),
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && segments.length === 5
    && segments[0] === "system-admin"
    && segments[1] === "groups"
    && segments[3] === "members"
    && segments[4] === "list",
  handle: async (context) => listGroupMembers(context.headers, context.segments[2] ?? "", pagination(context.body)),
});

registerMegaRoute({
  match: (method, segments) => method === "GET"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "users"
    && segments[3] === "groups",
  handle: async (context) => getUserGroups(context.headers, context.segments[2] ?? ""),
});
