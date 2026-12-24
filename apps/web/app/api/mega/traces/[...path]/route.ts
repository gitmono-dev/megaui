import {
  MegaBadRequestError,
  MegaConflictError,
  MegaNotFoundError,
  MegaUnauthorizedError,
} from "@megaui/engine";
import { megaSuccessResponse, megaFailureResponse } from "@/lib/adapter/envelope";
import { mapMegaErrorToHttpResponse } from "@/lib/adapter/errors";
import { readTrace, TraceError } from "@/lib/traces/upstream";

type Context = { params: Promise<{ path: string[] }> };

function failure(request: Request, status: number) {
  const error =
    status === 401
      ? new MegaUnauthorizedError("Unauthorized")
      : status === 404
        ? new MegaNotFoundError("Trace", "unavailable")
        : status === 409
          ? new MegaConflictError("Conflict")
          : status === 400 || status === 413
            ? new MegaBadRequestError("Invalid request")
            : new Error("Unavailable");
  return megaFailureResponse(mapMegaErrorToHttpResponse(error, request).body, status);
}

export async function GET(request: Request, context: Context) {
  let response: Response;
  try {
    if (request.method !== "GET") throw new TraceError(405);
    const { path } = await context.params;
    const data = await readTrace(
      request.headers,
      path,
      new URL(request.url).searchParams,
      request.signal,
    );
    response = megaSuccessResponse(data);
  } catch (error) {
    response = failure(request, error instanceof TraceError ? error.status : 503);
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Cookie");
  if (response.status === 405) response.headers.set("Allow", "GET");
  return response;
}

// Next otherwise executes GET as a fallback for HEAD.
export const HEAD = GET;
export const POST = GET;
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
export const OPTIONS = GET;
