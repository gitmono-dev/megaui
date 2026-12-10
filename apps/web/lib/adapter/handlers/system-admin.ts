import { getPool } from "@megaui/database";
import { MegaUnauthorizedError } from "@megaui/engine";
import { z } from "zod";

import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";
import { readSystemAdminAudit } from "@/lib/system-admin/audit-read";
import { readSystemAdminMe, requireSystemAdmin } from "@/lib/system-admin/gate";
import { setSystemAdminBanned } from "@/lib/system-admin/ban";
import { inviteSystemAdminByEmail } from "@/lib/system-admin/login-proof";
import { changeSystemAdminRole } from "@/lib/system-admin/role";
import { feishuBoundSql, isFeishuMode, principalOfUserRow } from "@/lib/system-admin/principal-lookup";

function assertNoNonHumanCredentialHeaders(headers: Headers): void {
  if (
    headers.get("authorization") ||
    headers.get("x-mega-bot-grant") ||
    headers.get("x-mega-service-assertion")
  ) {
    throw new MegaUnauthorizedError(
      "Non-human credential headers are not permitted on system-admin endpoints",
    );
  }
}

const inviteAdminSchema = z.object({
  email: z.string().trim().email().max(320),
}).strict();

const roleSchema = z.object({
  role: z.enum(["system_admin", "user"]),
  operationId: z.string().uuid(),
}).strict();
const banSchema = z.object({
  banned: z.boolean(),
  operationId: z.string().uuid(),
}).strict();
const usersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.string().optional(),
  /** Case-insensitive substring of the name, email, user ID or `fs_<user ID>`. */
  q: z.string().trim().max(200).optional(),
});

/** `%…%` for ILIKE with `%`, `_` and `\` taken literally (paired with `escape '\'`). */
export function likeContains(value: string): string {
  return `%${value.replace(/[\\%_]/g, character => `\\${character}`)}%`;
}
const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  beforeCreatedAt: z.string().datetime().optional(),
  beforeId: z.string().optional(),
}).refine(value => Boolean(value.beforeCreatedAt) === Boolean(value.beforeId));

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "audit"]),
  handle: async (context) => {
    await requireSystemAdmin(context.headers);
    const query = auditQuerySchema.parse(Object.fromEntries(context.searchParams));
    return readSystemAdminAudit({
      limit: query.limit,
      before: query.beforeCreatedAt && query.beforeId ? { createdAt: query.beforeCreatedAt, id: query.beforeId } : undefined,
    });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "me"]),
  handle: async (context) => readSystemAdminMe(context.headers),
});

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "users"]),
  handle: async (context) => {
    await requireSystemAdmin(context.headers);
    const query = usersQuerySchema.parse(Object.fromEntries(context.searchParams));
    const limit = Math.min(query.limit, 100);
    const search = query.q ? likeContains(query.q) : null;
    const result = await getPool().query<{
      id: string;
      name: string;
      email: string;
      role: string | null;
      banned: boolean | null;
      ban_expires: Date | null;
      feishu_bound: boolean;
    }>(
      `select account.id, account.name, account.email, account.role, account.banned, account.ban_expires,
              ${feishuBoundSql("account")} as feishu_bound
         from "user" as account
        where ($1::text is null or account.id collate "C" > $1 collate "C")
          and ($3::text is null
               or account.name ilike $3 escape '\\'
               or account.email ilike $3 escape '\\'
               or account.id ilike $3 escape '\\'
               or ('fs_' || account.id) ilike $3 escape '\\')
        order by account.id collate "C" limit $2`,
      [query.after ?? null, limit + 1, search],
    );
    const users = result.rows.slice(0, limit);
    const nextAfter = result.rows.length > limit ? users.at(-1)?.id ?? null : null;
    const feishuMode = isFeishuMode();
    return {
      users: users.map(user => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        banned: user.banned,
        banExpires: user.ban_expires,
        feishuBound: user.feishu_bound === true,
        mega2Principal: principalOfUserRow(user, feishuMode),
      })),
      nextAfter,
    };
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST"
    && only(segments, ["system-admin", "admins", "invite"]),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const body = inviteAdminSchema.parse(context.body ?? {});
    return inviteSystemAdminByEmail({
      actorUserId: actor.userId,
      email: body.email,
    });
  },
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
