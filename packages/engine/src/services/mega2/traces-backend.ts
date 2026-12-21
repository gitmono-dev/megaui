// megaui-only: read-only Mega2 traces session backend.
import { z } from "zod";
import { MegaNotFoundError } from "../../errors";
import { getMega2Json, type Mega2RequestOptions } from "./client";

const mega2TraceSessionSchema = z.record(z.string(), z.unknown());
export type Mega2TraceSession = z.output<typeof mega2TraceSessionSchema>;

export async function fetchMega2TraceSession(
  streamId: string,
  sessionId: string,
  options: Mega2RequestOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): Promise<Mega2TraceSession> {
  const path = `/api/v1/traces/streams/${encodeURIComponent(streamId)}/sessions/${encodeURIComponent(sessionId)}`;
  try {
    return await getMega2Json(path, mega2TraceSessionSchema, options, env);
  } catch (error) {
    if (error instanceof MegaNotFoundError) {
      throw new MegaNotFoundError("Session", sessionId);
    }
    throw error;
  }
}
