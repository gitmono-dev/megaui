import { z } from "zod";

import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";
import { readSystemAdminMe } from "@/lib/system-admin/gate";
import { setSystemAdminBanned } from "@/lib/system-admin/ban";
import { changeSystemAdminRole } from "@/lib/system-admin/role";

const roleSchema = z.object({
  role: z.enum(["system_admin", "user"]),
  operationId: z.string().uuid(),
}).strict();
const banSchema = z.object({
  banned: z.boolean(),
  operationId: z.string().uuid(),
}).strict();

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "me"]),
  handle: async (context) => readSystemAdminMe(context.headers),
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "users"
    && segments[3] === "role",
  handle: async (context) => {
    const body = roleSchema.parse(context.body);
    const targetUserId = context.segments[2] ?? "";
    return changeSystemAdminRole({
      headers: context.headers,
      targetUserId,
      role: body.role,
      operationId: body.operationId,
    });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && segments.length === 4
    && segments[0] === "system-admin"
    && segments[1] === "users"
    && segments[3] === "ban",
  handle: async (context) => {
    const body = banSchema.parse(context.body);
    return setSystemAdminBanned({
      headers: context.headers,
      targetUserId: context.segments[2] ?? "",
      banned: body.banned,
      operationId: body.operationId,
    });
  },
});
