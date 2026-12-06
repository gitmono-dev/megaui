// BOT-04 (DEFER-ADM-02): System admin Bot lifecycle BFF handlers & system_admin_audit wiring.
import { randomBytes } from "node:crypto";
import { getPool } from "@megaui/database";
import { MegaUnauthorizedError } from "@megaui/engine";
import { z } from "zod";

import { getBotsDomain } from "@/lib/engine";
import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { registerMegaRoute } from "../dispatch";
import { megaSuccessResponse } from "../envelope";
import { only } from "./shared";

const issueBotTokenBodySchema = z
  .object({
    label: z.string().nullable().optional(),
  })
  .strict();

const createBotBodySchema = z
  .object({
    slug: z.string(),
    displayName: z.string(),
    description: z.string().nullable().optional(),
    allowedScopes: z.array(z.string()),
    allowedPathPrefixes: z.array(z.string()).optional(),
  })
  .strict();

const updateBotBodySchema = z
  .object({
    displayName: z.string().optional(),
    description: z.string().nullable().optional(),
    allowedScopes: z.array(z.string()).optional(),
    allowedPathPrefixes: z.array(z.string()).optional(),
  })
  .strict();

function assertNoNonHumanCredentialHeaders(headers: Headers): void {
  if (
    headers.get("authorization") ||
    headers.get("x-mega-bot-grant") ||
    headers.get("x-mega-service-assertion")
  ) {
    throw new MegaUnauthorizedError(
      "Non-human credential headers are not permitted on system-admin bot endpoints",
    );
  }
}

export async function recordBotAdminAudit(input: {
  actorUserId: string;
  action:
    | "bot.created"
    | "bot.updated"
    | "bot.deactivated"
    | "bot.reactivated"
    | "bot.token.issued"
    | "bot.token.revoked";
  targetRef: string;
  result?: "success" | "rejected" | "failed";
  reasonCode?: string | null;
}): Promise<void> {
  await getPool().query(
    `insert into system_admin_audit
       (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
     values ($1, $2, 'user', $3, $4, $5, $6)`,
    [
      randomBytes(16).toString("hex"),
      input.actorUserId,
      input.action,
      input.targetRef,
      input.result ?? "success",
      input.reasonCode ?? null,
    ],
  );
}

registerMegaRoute({
  match: (method, segments) =>
    method === "GET" && only(segments, ["system-admin", "bots"]),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    await requireSystemAdmin(context.headers);
    const bots = await getBotsDomain().listBots();
    return { bots };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" && only(segments, ["system-admin", "bots"]),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const input = createBotBodySchema.parse(context.body ?? {});
    const bot = await getBotsDomain().createBot(input, actor.userId);
    await recordBotAdminAudit({
      actorUserId: actor.userId,
      action: "bot.created",
      targetRef: bot.id,
    });
    return { bot };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "PATCH" &&
    segments.length === 3 &&
    segments[0] === "system-admin" &&
    segments[1] === "bots" &&
    Boolean(segments[2]),
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const botId = context.segments[2]!;
    const input = updateBotBodySchema.parse(context.body ?? {});
    const bot = await getBotsDomain().updateBot(botId, input);
    await recordBotAdminAudit({
      actorUserId: actor.userId,
      action: "bot.updated",
      targetRef: bot.id,
    });
    return { bot };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" &&
    segments.length === 4 &&
    segments[0] === "system-admin" &&
    segments[1] === "bots" &&
    Boolean(segments[2]) &&
    segments[3] === "deactivate",
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const botId = context.segments[2]!;
    const result = await getBotsDomain().deactivateBot(botId);
    await recordBotAdminAudit({
      actorUserId: actor.userId,
      action: "bot.deactivated",
      targetRef: result.bot.id,
    });
    return result;
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" &&
    segments.length === 4 &&
    segments[0] === "system-admin" &&
    segments[1] === "bots" &&
    Boolean(segments[2]) &&
    segments[3] === "reactivate",
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const botId = context.segments[2]!;
    const bot = await getBotsDomain().reactivateBot(botId);
    await recordBotAdminAudit({
      actorUserId: actor.userId,
      action: "bot.reactivated",
      targetRef: bot.id,
    });
    return { bot };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "GET" &&
    segments.length === 4 &&
    segments[0] === "system-admin" &&
    segments[1] === "bots" &&
    Boolean(segments[2]) &&
    segments[3] === "tokens",
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    await requireSystemAdmin(context.headers);
    const botId = context.segments[2]!;
    const tokens = await getBotsDomain().listBotTokens(botId);
    return { tokens };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" &&
    segments.length === 4 &&
    segments[0] === "system-admin" &&
    segments[1] === "bots" &&
    Boolean(segments[2]) &&
    segments[3] === "tokens",
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const botId = context.segments[2]!;
    const input = issueBotTokenBodySchema.parse(context.body ?? {});
    const issued = await getBotsDomain().issueBotToken(
      botId,
      input,
      actor.userId,
    );
    await recordBotAdminAudit({
      actorUserId: actor.userId,
      action: "bot.token.issued",
      targetRef: `${botId}:${issued.token.id}`,
    });
    return megaSuccessResponse(issued, {
      headers: { "Cache-Control": "no-store" },
    });
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" &&
    segments.length === 6 &&
    segments[0] === "system-admin" &&
    segments[1] === "bots" &&
    Boolean(segments[2]) &&
    segments[3] === "tokens" &&
    Boolean(segments[4]) &&
    segments[5] === "revoke",
  handle: async (context) => {
    assertNoNonHumanCredentialHeaders(context.headers);
    const actor = await requireSystemAdmin(context.headers);
    const botId = context.segments[2]!;
    const tokenId = context.segments[4]!;
    const token = await getBotsDomain().revokeBotToken(botId, tokenId);
    await recordBotAdminAudit({
      actorUserId: actor.userId,
      action: "bot.token.revoked",
      targetRef: `${botId}:${token.id}`,
    });
    return { token };
  },
});
