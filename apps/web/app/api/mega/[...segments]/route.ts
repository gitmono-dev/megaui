// megaui:apps/next-app/app/api/mega/[...segments]/route.ts@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-03 / DEBT-03):
// - Session guard + dispatch + error mapping live in DIR-03 adapter modules.
// - Agent SSE streaming deferred to WA-06.
// - No test reset backdoor routes.

import { hasForbiddenNonHumanAuthHeader } from "@megaui/auth";
import { NextResponse } from "next/server";

import "@/lib/adapter/handlers/register";
import {
  dispatchMegaRequest,
  readMegaRequestBody,
} from "@/lib/adapter/dispatch";
import { requireSameOriginCsrf } from "@/lib/adapter/csrf";
import {
  megaFailureResponse,
  megaSuccessResponse,
} from "@/lib/adapter/envelope";
import {
  mapMegaErrorToHttpResponse,
  unauthorizedMegaResponse,
} from "@/lib/adapter/errors";
import { resolveWebActor } from "@/lib/enterprise-session";

interface MegaRouteContext {
  params: Promise<{ segments: string[] }>;
}

/**
 * A DELETE carries a JSON body only when it declares one (a non-zero `content-length`, a
 * chunked transfer, or a JSON `content-type`); a bodiless DELETE dispatches `body:
 * undefined` exactly as before.
 */
function deleteHasBody(request: Request): boolean {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > 0) return true;
  if (request.headers.get("transfer-encoding")?.toLowerCase().includes("chunked")) return true;
  return request.headers.get("content-type")?.toLowerCase().includes("json") ?? false;
}

function isSystemAdminMe(request: Request): boolean {
  return new URL(request.url).pathname.endsWith("/system-admin/me");
}

async function requireMegaSession(
  request: Request,
): Promise<NextResponse | undefined> {
  if (isSystemAdminMe(request)) {
    if (request.headers.get("cookie")) return undefined;
  } else if (await resolveWebActor(request.headers)) {
    return undefined;
  }
  const { status, body } = unauthorizedMegaResponse(request);
  return megaFailureResponse(body, status);
}

/**
 * A historical session link is a trace read. `resolveLegacySession` rejects mixed
 * credentials and lets Mega2's `public_read` decide, so a guest may reach it.
 * HEAD runs this handler too and stays gated.
 */
function isPublicSessionRead(request: Request, segments: readonly string[]): boolean {
  return request.method === "GET" && segments.length === 2 && segments[0] === "sessions";
}

/**
 * Image catalog and tag reads proxy Mega2's OCI read surface without forwarding
 * Web session cookies (`lib/adapter/handlers/images`). Guests may read when
 * Mega2's OCI policy allows; non-human auth headers and non-GET methods (including
 * HEAD) stay gated fail-closed.
 */
function isPublicImageRead(request: Request, segments: readonly string[]): boolean {
  return (
    request.method === "GET" &&
    segments[0] === "images" &&
    (segments.length === 1 || (segments.length === 2 && segments[1] === "tags"))
  );
}

function withPrivateNoStore(response: Response): Response {
  const vary = (response.headers.get("Vary") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!vary.some((part) => part.toLowerCase() === "cookie")) {
    vary.push("Cookie");
  }
  try {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", vary.join(", "));
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("Vary", vary.join(", "));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

export async function GET(request: Request, context: MegaRouteContext) {
  const { segments } = await context.params;
  const publicSessionRead = isPublicSessionRead(request, segments);
  const publicImageRead = isPublicImageRead(request, segments);
  const publicRead = publicSessionRead || publicImageRead;
  if (publicImageRead && hasForbiddenNonHumanAuthHeader(request.headers)) {
    const { status, body } = unauthorizedMegaResponse(request);
    return withPrivateNoStore(megaFailureResponse(body, status));
  }
  if (!publicRead) {
    const unauthenticated = await requireMegaSession(request);
    if (unauthenticated) return unauthenticated;
  }

  let response: Response;
  try {
    const data = await dispatchMegaRequest({
      method: "GET",
      segments,
      searchParams: new URL(request.url).searchParams,
      body: undefined,
      headers: request.headers,
    });
    response = data instanceof Response ? data : megaSuccessResponse(data);
  } catch (error) {
    const { status, body } = mapMegaErrorToHttpResponse(error, request);
    response = megaFailureResponse(body, status);
  }
  return publicRead ? withPrivateNoStore(response) : response;
}

export async function POST(request: Request, context: MegaRouteContext) {
  const csrfRejected = requireSameOriginCsrf(request);
  if (csrfRejected) return csrfRejected;

  const unauthenticated = await requireMegaSession(request);
  if (unauthenticated) return unauthenticated;

  try {
    const [{ segments }, body] = await Promise.all([
      context.params,
      readMegaRequestBody(request),
    ]);
    const data = await dispatchMegaRequest({
      method: "POST",
      segments,
      searchParams: new URL(request.url).searchParams,
      body,
      headers: request.headers,
    });
    if (data instanceof Response) return data;
    return megaSuccessResponse(data);
  } catch (error) {
    const { status, body } = mapMegaErrorToHttpResponse(error, request);
    return megaFailureResponse(body, status);
  }
}

export async function PUT(request: Request, context: MegaRouteContext) {
  const csrfRejected = requireSameOriginCsrf(request);
  if (csrfRejected) return csrfRejected;

  const unauthenticated = await requireMegaSession(request);
  if (unauthenticated) return unauthenticated;

  try {
    const [{ segments }, body] = await Promise.all([
      context.params,
      readMegaRequestBody(request),
    ]);
    const data = await dispatchMegaRequest({
      method: "PUT",
      segments,
      searchParams: new URL(request.url).searchParams,
      body,
      headers: request.headers,
    });
    if (data instanceof Response) return data;
    return megaSuccessResponse(data);
  } catch (error) {
    const { status, body } = mapMegaErrorToHttpResponse(error, request);
    return megaFailureResponse(body, status);
  }
}

export async function PATCH(request: Request, context: MegaRouteContext) {
  const csrfRejected = requireSameOriginCsrf(request);
  if (csrfRejected) return csrfRejected;

  const unauthenticated = await requireMegaSession(request);
  if (unauthenticated) return unauthenticated;

  try {
    const [{ segments }, body] = await Promise.all([
      context.params,
      readMegaRequestBody(request),
    ]);
    const data = await dispatchMegaRequest({
      method: "PATCH",
      segments,
      searchParams: new URL(request.url).searchParams,
      body,
      headers: request.headers,
    });
    if (data instanceof Response) return data;
    return megaSuccessResponse(data);
  } catch (error) {
    const { status, body } = mapMegaErrorToHttpResponse(error, request);
    return megaFailureResponse(body, status);
  }
}

export async function DELETE(request: Request, context: MegaRouteContext) {
  const csrfRejected = requireSameOriginCsrf(request);
  if (csrfRejected) return csrfRejected;

  const unauthenticated = await requireMegaSession(request);
  if (unauthenticated) return unauthenticated;

  try {
    const [{ segments }, body] = await Promise.all([
      context.params,
      deleteHasBody(request) ? readMegaRequestBody(request) : Promise.resolve(undefined),
    ]);
    const data = await dispatchMegaRequest({
      method: "DELETE",
      segments,
      searchParams: new URL(request.url).searchParams,
      body,
      headers: request.headers,
    });
    if (data instanceof Response) return data;
    return megaSuccessResponse(data);
  } catch (error) {
    const { status, body } = mapMegaErrorToHttpResponse(error, request);
    return megaFailureResponse(body, status);
  }
}
