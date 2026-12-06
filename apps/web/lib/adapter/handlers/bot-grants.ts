// BOT-06: Human-only cookie BFF handlers for /api/mega/bot-grants/**.
import { MegaUnauthorizedError } from "@megaui/engine";
import { z } from "zod";

import { getBotsDomain } from "@/lib/engine";
import { registerMegaRoute } from "../dispatch";
import { megaSuccessResponse } from "../envelope";
import { resolveActorUserId } from "../session";
import { only } from "./shared";

const issueBotGrantBodySchema = z
  .object({
    botId: z.string().min(1),
    label: z.string().nullable().optional(),
    scopes: z.array(z.string()),
    pathPrefixes: z.array(z.string()).optional(),
    resourceIds: z.array(z.string()).optional(),
    ttlSeconds: z.number().optional(),
  })
  .strict();

async function requireHumanCookieActorId(headers: Headers): Promise<string> {
  if (
    headers.get("authorization") ||
    headers.get("x-mega-bot-grant") ||
    headers.get("x-mega-service-assertion")
  ) {
    throw new MegaUnauthorizedError(
      "Non-cookie credential headers are not permitted on bot-grants endpoints",
    );
  }
  const userId = await resolveActorUserId(headers);
  if (!userId) {
    throw new MegaUnauthorizedError("A signed-in human session is required");
  }
  return userId;
}

registerMegaRoute({
  match: (method, segments) =>
    method === "GET" && only(segments, ["bot-grants", "bots"]),
  handle: async (context) => {
    await requireHumanCookieActorId(context.headers);
    const allBots = await getBotsDomain().listBots();
    const bots = allBots
      .filter((b) => b.status === "active")
      .map((b) => ({
        id: b.id,
        slug: b.slug,
        displayName: b.displayName,
        description: b.description,
        allowedScopes: b.allowedScopes,
        allowedPathPrefixes: b.allowedPathPrefixes,
      }));
    return { bots };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "GET" && only(segments, ["bot-grants"]),
  handle: async (context) => {
    const userId = await requireHumanCookieActorId(context.headers);
    const grants = await getBotsDomain().listUserBotGrants(userId);
    return { grants };
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" && only(segments, ["bot-grants"]),
  handle: async (context) => {
    const userId = await requireHumanCookieActorId(context.headers);
    const input = issueBotGrantBodySchema.parse(context.body ?? {});
    const issued = await getBotsDomain().issueBotGrant(input, userId);
    return megaSuccessResponse(issued, {
      headers: { "Cache-Control": "no-store" },
    });
  },
});

registerMegaRoute({
  match: (method, segments) =>
    method === "POST" &&
    segments.length === 3 &&
    segments[0] === "bot-grants" &&
    Boolean(segments[1]) &&
    segments[2] === "revoke",
  handle: async (context) => {
    const userId = await requireHumanCookieActorId(context.headers);
    const grantId = context.segments[1]!;
    const grant = await getBotsDomain().revokeBotGrant(grantId, userId);
    return { grant };
  },
});
