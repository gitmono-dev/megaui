// megaui-only (WF-03): project Mega2 trace sessions into the workspace session view.

import { fetchMega2TraceSession, type Mega2TraceSession } from "@megaui/engine";
import { z } from "zod";

import type { SessionFixture } from "../session-types";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { invalidRoute, segmentText } from "./shared";

const decisionsSchema = z.array(z.object({
  id: z.string(),
  label: z.string(),
  rationale: z.string(),
})).catch([]);
const evidenceSchema = z.array(z.object({
  id: z.string(),
  label: z.string(),
  href: z.string(),
})).catch([]);
const citationsSchema = z.array(z.object({
  id: z.string(),
  kind: z.enum(["file", "cl", "issue", "doc", "thread"]),
  label: z.string(),
  url: z.string(),
})).catch([]);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function firstText(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.length > 0);
}

function firstNonNegativeNumber(...values: unknown[]): number | undefined {
  return values.find((value): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0,
  );
}

function toSessionFixture(trace: Mega2TraceSession, requestedId: string): SessionFixture {
  const usage = asRecord(trace.usage) ?? {};
  const inputTokens = firstNonNegativeNumber(usage.inputTokens, usage.input_tokens) ?? 0;
  const outputTokens = firstNonNegativeNumber(usage.outputTokens, usage.output_tokens) ?? 0;

  return {
    id: firstText(trace.id, trace.session_id) ?? requestedId,
    title: firstText(trace.title, trace.session_key, trace.session_id, trace.id) ?? requestedId,
    status: trace.status === "running" ? "running" : "completed",
    threadRef: firstText(trace.threadRef, trace.thread_ref, trace.session_key) ?? "",
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: firstNonNegativeNumber(usage.totalTokens, usage.total_tokens) ?? inputTokens + outputTokens,
      latencyMs: firstNonNegativeNumber(usage.latencyMs, usage.latency_ms) ?? 0,
    },
    decisions: decisionsSchema.parse(trace.decisions),
    evidence: evidenceSchema.parse(trace.evidence),
    citations: citationsSchema.parse(trace.citations),
  };
}

async function dispatchSessionsGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments } = context;
  if (segments[0] === "sessions" && segments.length === 2) {
    const id = segmentText(segments[1]);
    const streamId = context.searchParams.get("streamId")?.trim() || "default";
    const trace = await fetchMega2TraceSession(streamId, id, { headers: context.headers });
    return toSessionFixture(trace, id);
  }
  return invalidRoute(segments);
}

registerMegaRoute({
  match: (method, segments) => method === "GET" && segments[0] === "sessions",
  handle: dispatchSessionsGet,
});
