// BOT-24: POST /api/mega/bot/v1/channels/[id]/messages — actorBotId persistence, dm 403, grant resource + delegator membership gates, best-effort collab hint.
import { eq } from "drizzle-orm";
import type { ChatSegment } from "@megaui/core";
import { getDb, megaChannelKinds, megaChannels } from "@megaui/database";
import { hasGrantResourceAccess } from "@megaui/engine";
import { z } from "zod";

import { authenticateBotRequest } from "@/lib/bot-api/auth";
import {
  BotApiError,
  botApiErrorResponse,
  botApiSuccessResponse,
} from "@/lib/bot-api/errors";
import { getChatDomain } from "@/lib/engine";

interface BotChannelMessagesRouteContext {
  params: Promise<{ id: string }>;
}

const chatSegmentSchema = z.union([
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("code"), language: z.string().optional(), text: z.string() }),
  z.object({ type: z.literal("link"), url: z.string(), text: z.string() }),
  z.object({ type: z.literal("cl-ref"), publicId: z.string().min(1) }),
  z.object({ type: z.literal("cl-ref"), number: z.number().int().positive() }),
  z.object({ type: z.literal("issue-ref"), number: z.number().int().positive() }),
  z.object({ type: z.literal("user-ref"), username: z.string().min(1) }),
  z.object({
    type: z.literal("file-ref"),
    path: z.string().min(1),
    line: z.number().int().positive().optional(),
  }),
]);

const botSendMessageSchema = z
  .object({
    text: z.string().trim().min(1).optional(),
    segments: z.array(chatSegmentSchema).min(1).optional(),
  })
  .refine((data) => Boolean(data.text || data.segments), {
    message: "Either text or segments is required",
  });

export async function POST(
  request: Request,
  context: BotChannelMessagesRouteContext,
) {
  try {
    const { id: rawId } = await context.params;
    const channelId = rawId?.trim();
    if (!channelId) {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Channel id is required");
    }

    const botCtx = await authenticateBotRequest(request, "channels:write", {
      requirePathPrefix: false,
    });

    let rawJson: unknown;
    try {
      rawJson = await request.json();
    } catch {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Request body must be valid JSON");
    }

    const parsed = botSendMessageSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new BotApiError(
        400,
        "MEGA_BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid message payload",
      );
    }

    const db = getDb();
    const [channelRow] = await db
      .select({ id: megaChannels.id, kind: megaChannels.kind })
      .from(megaChannels)
      .where(eq(megaChannels.id, channelId))
      .limit(1);

    if (!channelRow) {
      throw new BotApiError(404, "MEGA_NOT_FOUND", `Channel not found: ${channelId}`);
    }

    if (channelRow.kind === megaChannelKinds.DM) {
      throw new BotApiError(
        403,
        "BOT_DM_FORBIDDEN",
        "Posting messages to direct message (dm) channels via Bot API is permanently forbidden",
      );
    }

    const allowedInGrant = await hasGrantResourceAccess(
      db,
      botCtx.grant.id,
      "channel",
      channelId,
    );
    if (!allowedInGrant) {
      throw new BotApiError(
        403,
        "MEGA_FORBIDDEN",
        "Channel is not authorized in this Bot grant resource scope",
      );
    }

    const segments: ChatSegment[] = parsed.data.segments
      ? (parsed.data.segments as ChatSegment[])
      : [{ type: "text", text: parsed.data.text! }];

    const created = await getChatDomain().chat.sendChatMessage(
      {
        channelId,
        segments,
        actorBotId: botCtx.bot.id,
      },
      botCtx.delegatorUserId,
    );

    return botApiSuccessResponse(
      {
        ...created,
        authorId: botCtx.delegatorUserId,
        actorBotId: botCtx.bot.id,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return botApiErrorResponse(error);
  }
}
