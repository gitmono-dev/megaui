// BOT-11 / BOT-23: GET, PUT & DELETE(405) /api/mega/bot/v1/docs/[id].
import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, megaDocs } from "@megaui/database";
import {
  acquireRoomLock,
  DEFAULT_ROOM_LOCK_TTL_MS,
  hasGrantResourceAccess,
  MegaConflictError,
  releaseRoomLock,
  verifyRoomLock,
} from "@megaui/engine";
import { z } from "zod";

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

const BOT_LOCK_MIN_REMAINING_MS = 1_500;
const BOT_SAVE_DEADLINE_MS = 2_500;

const botEditDocSchema = z.object({
  body: z.string().trim().min(1, "body is required"),
  expectedBodyRevision: z
    .number()
    .int("expectedBodyRevision must be a positive integer")
    .positive("expectedBodyRevision must be a positive integer"),
  title: z.string().trim().min(1).optional(),
  excerpt: z.string().optional(),
  summary: z.string().optional(),
});

function customBotError(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function isPgQueryCanceled(error: unknown): boolean {
  let cur: unknown = error;
  for (let depth = 0; depth < 4 && cur && typeof cur === "object"; depth += 1) {
    if ((cur as { code?: unknown }).code === "57014") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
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

export async function PUT(request: Request, context: BotDocRouteContext) {
  try {
    const { id: rawId } = await context.params;
    const docId = rawId?.trim();
    if (!docId) {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Document id is required");
    }

    const botCtx = await authenticateBotRequest(request, "docs:write", {
      requirePathPrefix: false,
    });

    let rawJson: unknown;
    try {
      rawJson = await request.json();
    } catch {
      throw new BotApiError(400, "MEGA_BAD_REQUEST", "Request body must be valid JSON");
    }

    const parsed = botEditDocSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new BotApiError(
        400,
        "MEGA_BAD_REQUEST",
        parsed.error.issues[0]?.message ?? "Invalid document edit payload",
      );
    }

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

    const docsDomain = getDocsDomain();
    // Verify delegator write ACL before acquiring collab-server write lock.
    await docsDomain.acl.assert(docId, botCtx.delegatorUserId, "write");

    const lockRes = await acquireRoomLock(docId, DEFAULT_ROOM_LOCK_TTL_MS);
    if (!lockRes.acquired) {
      return customBotError(lockRes.status, lockRes.code, lockRes.message);
    }

    let committedEpoch: number | undefined;
    let lockVerifyFailed = false;
    try {
      const deadlineAt = Date.now() + BOT_SAVE_DEADLINE_MS;
      const updated = await docsDomain.docs.saveDoc(
        docId,
        {
          body: parsed.data.body,
          title: parsed.data.title,
          excerpt: parsed.data.excerpt,
          summary: parsed.data.summary,
          expectedBodyRevision: parsed.data.expectedBodyRevision,
          actorBotId: botCtx.bot.id,
          deadlineAt,
          beforeCommit: async () => {
            const ok = await verifyRoomLock(
              docId,
              lockRes.leaseId,
              BOT_LOCK_MIN_REMAINING_MS,
            );
            if (!ok) {
              lockVerifyFailed = true;
              return false;
            }
            return true;
          },
        },
        botCtx.delegatorUserId,
      );

      committedEpoch = updated.botWriteEpoch ?? 1;

      return botApiSuccessResponse(
        {
          ...updated,
          bodyRevision: updated.bodyRevision ?? 1,
          botWriteEpoch: committedEpoch,
          actorBotId: botCtx.bot.id,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    } catch (saveError) {
      if (isPgQueryCanceled(saveError)) {
        return customBotError(
          409,
          "DOC_WRITE_LOCK_LOST",
          "Bot document write timed out before commit",
        );
      }
      if (saveError instanceof MegaConflictError) {
        if (
          lockVerifyFailed ||
          saveError.message.includes("Pre-commit fence") ||
          saveError.message.includes("transaction deadline")
        ) {
          return customBotError(409, "DOC_WRITE_LOCK_LOST", saveError.message);
        }
        return customBotError(409, "DOC_REVISION_CONFLICT", saveError.message);
      }
      throw saveError;
    } finally {
      await releaseRoomLock(docId, lockRes.leaseId, committedEpoch);
    }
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
