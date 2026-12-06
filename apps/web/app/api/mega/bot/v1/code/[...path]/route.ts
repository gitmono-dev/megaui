// BOT-08: /api/mega/bot/v1/code/[...path] — 8 exact code:read allowlisted routes proxied to Mega2.
import { authenticateBotRequest } from "@/lib/bot-api/auth";
import { BotApiError, botApiErrorResponse } from "@/lib/bot-api/errors";
import {
  assertSafeRouteSegments,
  forwardBotRequestToMega2,
  parseOptionalTargetRepoPath,
} from "@/lib/bot-api/mega2-proxy";

interface CodeRouteContext {
  params: Promise<{ path: string[] }>;
}

const ALLOWED_GET_PATHS = new Set<string>([
  "latest-commit",
  "tree/commit-info",
  "blame",
  "tree/content-hash",
  "tree/dir-hash",
  "tree",
  "blob",
]);

const ALLOWED_POST_PATHS = new Set<string>(["edit/diff-preview"]);

function resolveTargetPathFromBody(rawBody: string): string | undefined {
  if (!rawBody.trim()) return undefined;
  try {
    const parsed = JSON.parse(rawBody) as { path?: unknown };
    return parseOptionalTargetRepoPath(parsed?.path);
  } catch {
    return undefined;
  }
}

async function handleCodeProxy(
  request: Request,
  context: CodeRouteContext,
  method: "GET" | "POST",
): Promise<Response> {
  try {
    const { path: rawSegments } = await context.params;
    const url = new URL(request.url);
    const segments = assertSafeRouteSegments(rawSegments, url.pathname);
    const joined = segments.join("/");

    const isAllowed =
      method === "GET"
        ? ALLOWED_GET_PATHS.has(joined)
        : ALLOWED_POST_PATHS.has(joined);
    if (!isAllowed) {
      throw new BotApiError(
        403,
        "BOT_ROUTE_FORBIDDEN",
        `Code route '${method} /${joined}' is not in the Bot code:read allowlist`,
      );
    }

    const rawBody = method === "POST" ? await request.text() : undefined;
    const targetPath =
      method === "GET"
        ? parseOptionalTargetRepoPath(url.searchParams.get("path"))
        : resolveTargetPathFromBody(rawBody ?? "");

    const botCtx = await authenticateBotRequest(request, "code:read", {
      requirePathPrefix: true,
      targetPath,
    });

    return await forwardBotRequestToMega2({
      context: botCtx,
      method,
      upstreamPath: `/api/v1/${joined}`,
      searchParams: url.searchParams,
      body: rawBody,
      contentType: request.headers.get("content-type"),
      accept: request.headers.get("accept"),
    });
  } catch (error) {
    return botApiErrorResponse(error);
  }
}

export async function GET(request: Request, context: CodeRouteContext) {
  return handleCodeProxy(request, context, "GET");
}

export async function POST(request: Request, context: CodeRouteContext) {
  return handleCodeProxy(request, context, "POST");
}

export async function PUT() {
  return botApiErrorResponse(
    new BotApiError(403, "BOT_ROUTE_FORBIDDEN", "Write methods are forbidden on Bot code routes"),
  );
}

export async function DELETE() {
  return botApiErrorResponse(
    new BotApiError(403, "BOT_ROUTE_FORBIDDEN", "Delete methods are forbidden on Bot code routes"),
  );
}
