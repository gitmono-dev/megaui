// BOT-12: POST /api/mega/bot/v1/channels — single-txn createChannel(tx) + registerGrantResource(tx), public/private only, dm -> 403 BOT_DM_FORBIDDEN.
import { getDb, type Database } from "@megaui/database";
import { registerGrantResource } from "@megaui/engine";
import { z } from "zod";

import { authenticateBotRequest } from "@/lib/bot-api/auth";
import {
  BotApiError,
  botApiErrorResponse,
  botApiSuccessResponse,
} from "@/lib/bot-api/errors";
import { getChatDomain } from "@/lib/engine";

const botCreateChannelSchema = z.object({
  name: z.string().trim().min(1, "Channel name is required"),
  type: z.string().trim().min(1).optional(),
  visibility: z.string().trim().min(1).optional(),
  topic: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const botCtx = await authenticateBotRequest(request, "channels:write", {
      requirePathPrefix: false,
    });

    let rawJson: unknown;
    try {
      rawJson = await request.json();
    } catch {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Request body must be valid JSON");
    }

    const parsed = botCreateChannelSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new BotApiError(
        400,
        "MEGA_BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid channel payload",
      );
    }

    const rawType = (parsed.data.type ?? parsed.data.visibility ?? "").toLowerCase();
    if (rawType === "dm") {
      throw new BotApiError(
        403,
        "BOT_DM_FORBIDDEN",
        "Creating direct message (dm) channels via Bot API is permanently forbidden",
      );
    }
    if (rawType !== "public" && rawType !== "private") {
      throw new BotApiError(
        400,
        "MEGA_BAD_REQUEST",
        "Channel type must be 'public' or 'private'",
      );
    }

    const db = getDb();
    const chatDomain = getChatDomain();
    const created = await db.transaction(async (tx) => {
      const channel = await chatDomain.members.createChannel(
        {
          name: parsed.data.name,
          visibility: rawType,
          topic: parsed.data.topic,
        },
        botCtx.delegatorUserId,
        { tx: tx as unknown as Database },
      );

      await registerGrantResource(tx, {
        grantId: botCtx.grant.id,
        resourceType: "channel",
        resourceId: channel.id,
      });

      return channel;
    });

    return botApiSuccessResponse(
      {
        ...created,
        type: created.visibility,
        createdBy: botCtx.delegatorUserId,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return botApiErrorResponse(error);
  }
}
