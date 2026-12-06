// BOT-22: /api/mega/bot/v1/cls/[...path] — 8 cl:read + 3 cl:collab_write routes proxied to Mega2 /api/v1/cl/**.
import type { BotScope } from "@megaui/engine";

import { authenticateBotRequest } from "@/lib/bot-api/auth";
import { BotApiError, botApiErrorResponse } from "@/lib/bot-api/errors";
import {
  assertSafeRouteSegments,
  forwardBotRequestToMega2,
} from "@/lib/bot-api/mega2-proxy";

interface ClRouteContext {
  params: Promise<{ path: string[] }>;
}

const ALLOWED_CL_GET_ACTIONS = new Set<string>([
  "detail",
  "merge-box",
  "mui-tree",
  "files-list",
  "update-status",
  "commits",
]);

const ALLOWED_CL_POST_ACTIONS = new Map<string, BotScope>([
  ["files-changed", "cl:read"],
  ["comment", "cl:collab_write"],
  ["title", "cl:collab_write"],
  ["status", "cl:collab_write"],
]);

interface ResolvedClRoute {
  readonly requiredScope: BotScope;
  readonly isStatusTransition: boolean;
}

function resolveAllowedClRoute(
  method: "GET" | "POST",
  segments: readonly string[],
): ResolvedClRoute | null {
  if (method === "POST" && segments.length === 1 && segments[0] === "list") {
    return { requiredScope: "cl:read", isStatusTransition: false };
  }
  if (segments.length === 2) {
    const action = segments[1]!;
    if (method === "GET" && ALLOWED_CL_GET_ACTIONS.has(action)) {
      return { requiredScope: "cl:read", isStatusTransition: false };
    }
    if (method === "POST") {
      const scope = ALLOWED_CL_POST_ACTIONS.get(action);
      if (scope) {
        return {
          requiredScope: scope,
          isStatusTransition: action === "status",
        };
      }
    }
  }
  return null;
}

function assertAllowedClStatusBody(rawBody: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new BotApiError(400, "MEGA_BAD_REQUEST", "Request body must be valid JSON");
  }
  const status =
    parsed && typeof parsed === "object" && "status" in parsed
      ? (parsed as { status?: unknown }).status
      : undefined;
  if (typeof status !== "string" || status.trim().length === 0) {
    throw new BotApiError(400, "MEGA_BAD_REQUEST", "Field 'status' is required");
  }
  const normalized = status.trim().toLowerCase();
  if (normalized === "draft" || normalized === "open") {
    return;
  }
  if (normalized === "closed" || normalized === "merged") {
    throw new BotApiError(
      403,
      "BOT_CL_STATUS_FORBIDDEN",
      `Delegated bots cannot transition CL status to '${normalized}'`,
    );
  }
  throw new BotApiError(
    403,
    "BOT_CL_STATUS_FORBIDDEN",
    `Delegated bots may only transition CL status to 'draft' or 'open'`,
  );
}

async function handleClProxy(
  request: Request,
  context: ClRouteContext,
  method: "GET" | "POST",
): Promise<Response> {
  try {
    const { path: rawSegments } = await context.params;
    const url = new URL(request.url);
    const segments = assertSafeRouteSegments(rawSegments, url.pathname);
    const resolved = resolveAllowedClRoute(method, segments);
    if (!resolved) {
      throw new BotApiError(
        403,
        "BOT_ROUTE_FORBIDDEN",
        `CL route '${method} /${segments.join("/")}' is not in the Bot CL allowlist`,
      );
    }

    const rawBody = method === "POST" ? await request.text() : undefined;
    if (resolved.isStatusTransition) {
      assertAllowedClStatusBody(rawBody ?? "");
    }

    const botCtx = await authenticateBotRequest(request, resolved.requiredScope, {
      requirePathPrefix: true,
    });

    return await forwardBotRequestToMega2({
      context: botCtx,
      method,
      upstreamPath: `/api/v1/cl/${segments.join("/")}`,
      searchParams: url.searchParams,
      body: rawBody,
      contentType: request.headers.get("content-type"),
      accept: request.headers.get("accept"),
    });
  } catch (error) {
    return botApiErrorResponse(error);
  }
}

export async function GET(request: Request, context: ClRouteContext) {
  return handleClProxy(request, context, "GET");
}

export async function POST(request: Request, context: ClRouteContext) {
  return handleClProxy(request, context, "POST");
}

export async function PUT() {
  return botApiErrorResponse(
    new BotApiError(403, "BOT_ROUTE_FORBIDDEN", "PUT is forbidden on Bot CL routes"),
  );
}

export async function PATCH() {
  return botApiErrorResponse(
    new BotApiError(403, "BOT_ROUTE_FORBIDDEN", "PATCH is forbidden on Bot CL routes"),
  );
}

export async function DELETE() {
  return botApiErrorResponse(
    new BotApiError(403, "BOT_ROUTE_FORBIDDEN", "DELETE is forbidden on Bot CL routes"),
  );
}
