import { MegaNotFoundError, MegaUnauthorizedError } from "@megaui/engine";

import { resolveLegacySession, TraceError } from "@/lib/traces/upstream";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { invalidRoute } from "./shared";

// Historical links have no implicit stream. Never invent usage or a completed run.
async function dispatchSessionsGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments, searchParams, headers } = context;
  if (segments[0] !== "sessions" || segments.length !== 2) return invalidRoute(segments);
  const id = segments[1] ?? "";
  const streams = searchParams.getAll("streamId");
  const stream = streams[0];
  if (streams.length !== 1 || !stream || id === "sess_demo")
    throw new MegaNotFoundError("Session", id);
  try {
    const session = await resolveLegacySession(headers, stream, id);
    return {
      ...session,
      id: session.session_id,
      title: session.session_key || session.session_id,
      threadRef: session.session_key,
      decisions: [],
      evidence: [],
      citations: [],
    };
  } catch (error) {
    if (error instanceof TraceError && error.status === 404)
      throw new MegaNotFoundError("Session", id);
    if (error instanceof TraceError && error.status === 401)
      throw new MegaUnauthorizedError("Unauthorized");
    throw error;
  }
}

registerMegaRoute({
  match: (method, segments) => method === "GET" && segments[0] === "sessions",
  handle: dispatchSessionsGet,
});
