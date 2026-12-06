// BOT-11: POST /api/mega/bot/v1/docs — single-txn createDoc(tx, actorBotId) + registerGrantResource(tx).
import { getDb, type Database } from "@megaui/database";
import { registerGrantResource } from "@megaui/engine";
import { z } from "zod";

import { authenticateBotRequest } from "@/lib/bot-api/auth";
import {
  BotApiError,
  botApiErrorResponse,
  botApiSuccessResponse,
} from "@/lib/bot-api/errors";
import { getDocsDomain } from "@/lib/engine";

const EMPTY_DOC_BODY_JSON = JSON.stringify({
  root: { type: "root", version: 1, children: [] },
});

const botCreateDocSchema = z.object({
  title: z.string().trim().min(1),
  body: z.string().trim().min(1).optional(),
  excerpt: z.string().optional(),
  folderId: z.string().trim().min(1).optional(),
});

export async function POST(request: Request) {
  try {
    const botCtx = await authenticateBotRequest(request, "docs:write", {
      requirePathPrefix: false,
    });

    let rawJson: unknown;
    try {
      rawJson = await request.json();
    } catch {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Request body must be valid JSON");
    }

    const parsed = botCreateDocSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new BotApiError(
        400,
        "MEGA_BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid document payload",
      );
    }

    const db = getDb();
    const docsDomain = getDocsDomain();
    const bodyJson = parsed.data.body ?? EMPTY_DOC_BODY_JSON;

    const created = await db.transaction(async (tx) => {
      const doc = await docsDomain.docs.createDoc(
        {
          title: parsed.data.title,
          body: bodyJson,
          excerpt: parsed.data.excerpt,
          folderId: parsed.data.folderId,
          actorBotId: botCtx.bot.id,
        },
        botCtx.delegatorUserId,
        { tx: tx as unknown as Database, actorBotId: botCtx.bot.id },
      );

      await registerGrantResource(tx, {
        grantId: botCtx.grant.id,
        resourceType: "doc",
        resourceId: doc.id,
      });

      return doc;
    });

    return botApiSuccessResponse(
      {
        ...created,
        bodyRevision: created.bodyRevision ?? 1,
        botWriteEpoch: created.botWriteEpoch ?? 1,
        actorBotId: botCtx.bot.id,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return botApiErrorResponse(error);
  }
}
