import { hasForbiddenNonHumanAuthHeader } from "@megaui/auth";
import { resolveWebActor } from "@/lib/enterprise-session";
import { capabilities, legacySessionRoute, sessionDetail, traceRoute } from "./contract";

export class TraceError extends Error {
  constructor(readonly status: number) {
    super("Trace request failed");
  }
}

export const RESPONSE_LIMIT = 1_048_576;

async function boundedJson(response: Response) {
  if (!response.body) throw new TraceError(502);
  const reader = response.body.getReader();
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    function decode(value?: Uint8Array) {
      try {
        return decoder.decode(value, { stream: value !== undefined });
      } catch {
        throw new TraceError(502);
      }
    }
    let size = 0;
    let text = "";
    if (Number(response.headers.get("content-length")) > RESPONSE_LIMIT) throw new TraceError(413);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > RESPONSE_LIMIT) throw new TraceError(413);
      text += decode(value);
    }
    text += decode();
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new TraceError(502);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** Forward only the exact Better Auth cookie used for this actor, or none for a guest. */
export async function readTrace(
  headers: Headers,
  path: readonly string[],
  query: URLSearchParams,
  signal?: AbortSignal,
) {
  return requestTrace(headers, path, query, signal, false);
}

// Only this historical endpoint accepts a key or an old UUID. Mega2 resolves
// it within the authorized stream and rejects ambiguous aliases.
export async function resolveLegacySession(headers: Headers, stream: string, alias: string) {
  const path = ["streams", stream, "sessions", alias];
  const result = await requestTrace(headers, path, new URLSearchParams(), undefined, true);
  return sessionDetail.parse(result);
}

async function requestTrace(
  headers: Headers,
  path: readonly string[],
  query: URLSearchParams,
  signal: AbortSignal | undefined,
  legacySession: boolean,
) {
  const tokens = (headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => /^(?:__Secure-)?better-auth\.session_token=.+$/.test(part));
  if (hasForbiddenNonHumanAuthHeader(headers) || tokens.length > 1) throw new TraceError(401);
  // Without a verified session the read is anonymous: an absent, stale or
  // invalid cookie is never forwarded, and Mega2's `public_read` decides.
  const forwarded = new Headers();
  if (tokens[0] && (await resolveWebActor(new Headers({ cookie: tokens[0] }))))
    forwarded.set("cookie", tokens[0]);
  const route = legacySession ? legacySessionRoute(path) : traceRoute(path);
  if (!route) throw new TraceError(404);
  const allowed = new Set<string>(route[1]);
  for (const key of query.keys()) {
    if (!allowed.delete(key)) throw new TraceError(400);
  }
  const origin = new URL(process.env.MEGA2_PUBLIC_BASE_URL ?? "");
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new TraceError(503);
  const timeout = AbortSignal.timeout(8000);
  const options: RequestInit = {
    headers: forwarded,
    cache: "no-store",
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  };
  async function get(suffix: string) {
    const response = await fetch(new URL("/api/v1/traces/" + suffix, origin), options);
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new TraceError(
        [400, 401, 404, 409, 413, 503].includes(response.status) ? response.status : 502,
      );
    }
    return boundedJson(response);
  }
  const caps = capabilities.safeParse(await get("capabilities"));
  if (!caps.success) throw new TraceError(503);
  if (route[0] === "capabilities") return checkedEnvelope(caps.data);
  const parsed = route[2].safeParse(
    await get(path.map(encodeURIComponent).join("/") + (query.size ? "?" + query.toString() : "")),
  );
  if (!parsed.success) throw new TraceError(502);
  const data = parsed.data;
  if (!legacySession && "session_id" in data && data.session_id !== path[3])
    throw new TraceError(502);
  if ("checkpoint_id" in data && data.checkpoint_id !== path[5]) throw new TraceError(502);
  if (
    "items" in data &&
    data.items.some(
      (item) =>
        ("target_id" in item && item.target_id !== path[1]) ||
        ("checkpoint_id" in item && item.session_id !== path[3]),
    )
  )
    throw new TraceError(502);
  if (
    "text" in data &&
    ((!query.has("cursor") && data.byte_start !== 0) ||
      data.byte_end - data.byte_start > Math.min(Number(query.get("max_bytes") ?? 16384), 131072))
  )
    throw new TraceError(502);
  return checkedEnvelope(data);
}

function checkedEnvelope<T>(data: T) {
  if (new TextEncoder().encode(JSON.stringify({ data })).length > RESPONSE_LIMIT)
    throw new TraceError(413);
  return data;
}
