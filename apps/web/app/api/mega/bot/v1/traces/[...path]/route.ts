// BOT-09: /api/mega/bot/v1/traces/[...path] — 9 read-only GET traces routes, opaque 404 passthrough, zero transcript logging.
import { authenticateBotRequest } from "@/lib/bot-api/auth";
import { BotApiError, botApiErrorResponse } from "@/lib/bot-api/errors";
import {
  assertSafeRouteSegments,
  forwardBotRequestToMega2,
} from "@/lib/bot-api/mega2-proxy";

interface TracesRouteContext {
  params: Promise<{ path: string[] }>;
}

/**
 * Matches the 9 exact read-only Mega2 traces GET routes and returns the anonymized route template
 * for metadata-only logging (never logging raw IDs or transcript payloads).
 */
function matchAllowedTracesTemplate(segments: readonly string[]): string | null {
  const len = segments.length;
  if (len === 1 && segments[0] === "capabilities") {
    return "/traces/capabilities";
  }
  if (len === 2 && segments[0] === "targets" && segments[1] === "resolve") {
    return "/traces/targets/resolve";
  }
  if (len === 3 && segments[0] === "targets" && segments[2] === "streams") {
    return "/traces/targets/{target_id}/streams";
  }
  if (len === 3 && segments[0] === "streams" && segments[2] === "search") {
    return "/traces/streams/{stream_id}/search";
  }
  if (len === 3 && segments[0] === "streams" && segments[2] === "sessions") {
    return "/traces/streams/{stream_id}/sessions";
  }
  if (len === 4 && segments[0] === "streams" && segments[2] === "sessions") {
    return "/traces/streams/{stream_id}/sessions/{session_id}";
  }
  if (
    len === 5 &&
    segments[0] === "streams" &&
    segments[2] === "sessions" &&
    segments[4] === "checkpoints"
  ) {
    return "/traces/streams/{stream_id}/sessions/{session_id}/checkpoints";
  }
  if (
    len === 6 &&
    segments[0] === "streams" &&
    segments[2] === "sessions" &&
    segments[4] === "checkpoints"
  ) {
    return "/traces/streams/{stream_id}/sessions/{session_id}/checkpoints/{checkpoint_id}";
  }
  if (
    len === 7 &&
    segments[0] === "streams" &&
    segments[2] === "sessions" &&
    segments[4] === "checkpoints" &&
    segments[6] === "transcript"
  ) {
    return "/traces/streams/{stream_id}/sessions/{session_id}/checkpoints/{checkpoint_id}/transcript";
  }
  return null;
}

function methodNotAllowed(): Response {
  const res = botApiErrorResponse(
    new BotApiError(
      405,
      "BOT_METHOD_NOT_ALLOWED",
      "Bot traces proxy only permits GET requests",
    ),
  );
  res.headers.set("Allow", "GET");
  return res;
}

export async function GET(request: Request, context: TracesRouteContext) {
  try {
    const { path: rawSegments } = await context.params;
    const url = new URL(request.url);
    const segments = assertSafeRouteSegments(rawSegments, url.pathname);
    const routeTemplate = matchAllowedTracesTemplate(segments);
    if (!routeTemplate) {
      throw new BotApiError(
        403,
        "BOT_ROUTE_FORBIDDEN",
        `Traces route 'GET /${segments.join("/")}' is not in the Bot traces:read allowlist`,
      );
    }

    const botCtx = await authenticateBotRequest(request, "traces:read", {
      requirePathPrefix: true,
    });

    const upstreamPath = `/api/v1/traces/${segments.map(encodeURIComponent).join("/")}`;
    const response = await forwardBotRequestToMega2({
      context: botCtx,
      method: "GET",
      upstreamPath,
      searchParams: url.searchParams,
      accept: request.headers.get("accept"),
    });

    // Metadata-only log: strictly botId, grantId, routeTemplate, status (never transcript body).
    console.info(
      JSON.stringify({
        event: "bot.traces.proxy",
        botId: botCtx.bot.id,
        grantId: botCtx.grant.id,
        routeTemplate,
        status: response.status,
      }),
    );

    return response;
  } catch (error) {
    return botApiErrorResponse(error);
  }
}

export async function POST() {
  return methodNotAllowed();
}

export async function PUT() {
  return methodNotAllowed();
}

export async function PATCH() {
  return methodNotAllowed();
}

export async function DELETE() {
  return methodNotAllowed();
}
