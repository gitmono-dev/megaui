import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,256}$/);
// Legacy source keys follow Libra metadata. Fallback keys identify a single
// checkpoint. Neither syntax is a canonical stream, session or resource ID.
export function isLegacySessionAlias(value: string): boolean {
  return (
    value !== "." &&
    value !== ".." &&
    value !== "sess_demo" &&
    (/^[A-Za-z0-9_.-]{1,256}$/.test(value) ||
      /^fallback:[A-Za-z0-9_-]{1,256}$/.test(value) ||
      /^unsupported:[A-Za-z0-9_.-]{3,256}$/.test(value))
  );
}

const n = z.number().int().nonnegative();
const optionalText = z.string().nullable();
const completeness = z.object({
  complete: z.boolean(),
  redacted: z.boolean(),
  missing_raw: z.boolean(),
  status: z.string(),
});
export const capabilities = z.object({
  protocol: z.literal("libra-traces/v1"),
  snapshot_read_version: z.literal(2),
  // Mega2 preserves the operator's UUID spelling. It is never a route segment.
  server_id: id.or(
    z.string().refine((value) => {
      const wrapped = value.match(/^(?:urn:uuid:([0-9a-fA-F-]{36})|\{([0-9a-fA-F-]{36})\})$/);
      return !!wrapped && z.guid().safeParse(wrapped[1] ?? wrapped[2]).success;
    }),
  ),
  search_ready: z.boolean(),
  limits: z.record(z.string(), n),
  api_version: z.literal("v1").optional(),
  schema_version: z.literal(1).optional(),
});
const target = z.object({ target_id: id, project_path: z.string(), target_kind: z.string() });
const stream = z.object({
  stream_id: id,
  target_id: id,
  owner: z.string(),
  source: z.string(),
  epoch: z.string(),
  hash_kind: z.string(),
  accepted_tip: optionalText,
  indexed_tip: optionalText,
  status: z.string(),
});
const session = z.object({
  session_id: id,
  session_key: z.string(),
  checkpoint_count: n,
  capture_time: optionalText,
  accepted_watermark: optionalText,
  indexed_watermark: optionalText,
  code_link: optionalText,
});
export const sessionDetail = session.extend({ completeness });
const checkpoint = z.object({
  checkpoint_id: id,
  checkpoint_key: z.string(),
  session_id: id,
  original_tree: z.string(),
  resource_count: n,
  byte_start: n.nullable(),
  byte_end: n.nullable(),
  code_link: optionalText,
  completeness,
});
const thinking = z
  .object({
    schema_version: z.literal(1),
    checkpoint_id: id,
    resource_id: id,
    content_digest: z.string().regex(/^[0-9a-f]{64}$/),
    block_count: n,
    items: z
      .array(
        z.object({
          turn_key: z.string().nullable(),
          thinking: z.string(),
          thinkingSignature: z.string().nullable(),
          redacted: z.boolean().optional(),
        }),
      )
      .max(200),
    truncated: z.boolean(),
    next_cursor: z.string().min(1).nullable(),
  })
  .refine(
    (page) =>
      page.truncated === (page.next_cursor !== null) &&
      page.items.length <= page.block_count &&
      (!page.truncated || page.items.length > 0) &&
      (!page.truncated || page.items.length < page.block_count),
  );
const transcript = z
  .object({
    schema_version: z.literal(1),
    checkpoint_id: id,
    resource_id: id,
    content_digest: z.string().regex(/^[0-9a-f]{64}$/),
    byte_start: n,
    byte_end: n,
    text: z.string(),
    truncated: z.boolean(),
    next_cursor: z.string().min(1).nullable(),
  })
  .refine(
    (page) =>
      page.byte_end - page.byte_start === new TextEncoder().encode(page.text).length &&
      page.truncated === (page.next_cursor !== null) &&
      (!page.truncated || page.text.length > 0),
  );

export type TraceCapabilities = z.infer<typeof capabilities>;
export type TraceTarget = z.infer<typeof target>;
export type TraceStream = z.infer<typeof stream>;
export type TraceSession = z.infer<typeof session>;
export type TraceSessionDetail = z.infer<typeof sessionDetail>;
export type TraceCheckpoint = z.infer<typeof checkpoint>;
export type TraceThinking = z.infer<typeof thinking>;
export type TraceTranscript = z.infer<typeof transcript>;
export type TracePage<T> = { schema_version: number; items: T[]; next_cursor: string | null };

const page = <T extends z.ZodType>(item: T) =>
  z.object({
    schema_version: z.literal(1),
    items: z.array(item).max(200),
    next_cursor: z.string().min(1).nullable(),
  });
const pagination = ["limit", "cursor"];
const routes = [
  ["capabilities", [], capabilities],
  ["targets/resolve", ["path"], target],
  ["targets/:id/streams", [...pagination, "owner", "source", "epoch"], page(stream)],
  [
    "streams/:id/sessions",
    [...pagination, "agent", "session", "code_commit", "since", "until"],
    page(session),
  ],
  ["streams/:id/sessions/:id", [], sessionDetail],
  ["streams/:id/sessions/:id/checkpoints", pagination, page(checkpoint)],
  ["streams/:id/sessions/:id/checkpoints/:id", [], checkpoint],
  ["streams/:id/sessions/:id/checkpoints/:id/transcript", ["max_bytes", "cursor"], transcript],
  ["streams/:id/sessions/:id/checkpoints/:id/thinking", ["cursor"], thinking],
] as const;

export function legacySessionRoute(path: readonly string[]) {
  if (
    path.length === 4 &&
    path[0] === "streams" &&
    id.safeParse(path[1]).success &&
    path[2] === "sessions" &&
    path[3] &&
    isLegacySessionAlias(path[3])
  )
    return ["streams/:id/sessions/:id", [], sessionDetail] as const;
  return undefined;
}

export function traceRoute(path: readonly string[]) {
  return routes.find(([pattern]) => {
    const segments = pattern.split("/");
    return (
      path.length === segments.length &&
      segments.every((part, index) =>
        part === ":id" ? id.safeParse(path[index]).success : part === path[index],
      )
    );
  });
}
