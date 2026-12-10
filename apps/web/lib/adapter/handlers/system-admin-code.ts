import { z } from "zod";

import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";
import { readCodeAdminsForAdmin } from "../../system-admin/cedar-acl";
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

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "code-admins"]),
  // `{ admins, adminEntries }`: the raw principals plus who each one is locally.
  handle: async (context) => readCodeAdminsForAdmin(context.headers),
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

/**
 * The queue id of `POST system-admin/push-queue/cancel/{id}` (Mega2's own shape) or
 * `POST system-admin/push-queue/{id}/cancel`; `undefined` for any other path. The id
 * itself is validated by `cancelPushQueueItem`.
 */
export function pushQueueCancelId(segments: readonly string[]): string | undefined {
  if (segments.length !== 4 || segments[0] !== "system-admin" || segments[1] !== "push-queue") return undefined;
  if (segments[2] === "cancel") return segments[3];
  if (segments[3] === "cancel") return segments[2];
  return undefined;
}

registerMegaRoute({
  match: (method, segments) => method === "POST" && pushQueueCancelId(segments) !== undefined,
  handle: async (context) => {
    const body = z.object({ operationId: z.string().uuid() }).strict().parse(context.body);
    return cancelPushQueueItem({ headers: context.headers, id: pushQueueCancelId(context.segments) ?? "", ...body });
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

