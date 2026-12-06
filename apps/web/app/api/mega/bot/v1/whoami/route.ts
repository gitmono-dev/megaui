// BOT-36: GET /api/mega/bot/v1/whoami diagnostic endpoint (zero credential echo, Cache-Control: no-store).
import { authenticateBotRequest } from "@/lib/bot-api/auth";
import {
  botApiErrorResponse,
  botApiSuccessResponse,
} from "@/lib/bot-api/errors";

export async function GET(request: Request) {
  try {
    const ctx = await authenticateBotRequest(request, undefined, {
      requirePathPrefix: false,
    });
    return botApiSuccessResponse(
      {
        bot: {
          id: ctx.bot.id,
          slug: ctx.bot.slug,
          displayName: ctx.bot.displayName,
        },
        delegator: {
          userId: ctx.delegatorUserId,
          username: ctx.delegatorUsername,
        },
        grant: {
          id: ctx.grant.id,
          expiresAt: ctx.grant.expiresAt,
        },
        effectiveScopes: ctx.effectiveScopes,
        effectivePathPrefixes: ctx.effectivePathPrefixes,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return botApiErrorResponse(error);
  }
}
