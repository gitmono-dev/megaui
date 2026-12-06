// BOT-11: GET /api/mega/bot/v1/docs/[id] (delegator ACL + grant resource set) & DELETE -> 405.
import { and, eq, isNull } from "drizzle-orm";
import { getDb, megaDocs } from "@megaui/database";
import { hasGrantResourceAccess } from "@megaui/engine";

import { authenticateBotRequest } from "@/lib/bot-api/auth";
import {
  BotApiError,
  botApiErrorResponse,
  botApiSuccessResponse,
} from "@/lib/bot-api/errors";
import { getDocsDomain } from "@/lib/engine";

interface BotDocRouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: BotDocRouteContext) {
  try {
    const { id: rawId } = await context.params;
    const docId = rawId?.trim();
    if (!docId) {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Document id is required");
    }

    const botCtx = await authenticateBotRequest(request, "docs:write", {
      requirePathPrefix: false,
    });

    const db = getDb();
    const allowedInGrant = await hasGrantResourceAccess(
      db,
      botCtx.grant.id,
      "doc",
      docId,
    );
    if (!allowedInGrant) {
      throw new BotApiError(
        403,
        "MEGA_FORBIDDEN",
        "Document is not authorized in this Bot grant resource scope",
      );
    }

    const doc = await getDocsDomain().docs.getDoc(docId, botCtx.delegatorUserId);
    const [row] = await db
      .select({ actorBotId: megaDocs.actorBotId })
      .from(megaDocs)
      .where(and(eq(megaDocs.id, docId), isNull(megaDocs.deletedAt)))
      .limit(1);

    return botApiSuccessResponse(
      {
        ...doc,
        bodyRevision: doc.bodyRevision ?? 1,
        botWriteEpoch: doc.botWriteEpoch ?? 1,
        actorBotId: row?.actorBotId ?? null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return botApiErrorResponse(error);
  }
}

export async function DELETE() {
  const res = botApiErrorResponse(
    new BotApiError(
      405,
      "BOT_METHOD_NOT_ALLOWED",
      "Deleting documents via Bot API is permanently forbidden",
    ),
  );
  res.headers.set("Allow", "GET, PUT");
  return res;
}
