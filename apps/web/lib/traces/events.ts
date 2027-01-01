// Format adapters operate only on the currently verified UTF-8 window.
type RecordValue = Record<string, unknown>;
export type Kind = "user" | "assistant" | "thinking" | "tool" | "raw";
export type TraceEvent = {
  kind: Kind;
  text: string;
  name?: string;
  callId?: string;
  result?: string;
  failed?: boolean;
  output?: boolean;
  time?: string;
};
function object(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
}
function string(value: unknown) {
  return typeof value === "string" ? value : "";
}
function display(value: unknown) {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value ?? "") ?? ""; } catch { return ""; }
}
function message(row: RecordValue): TraceEvent[] {
  const payload = object(row.payload);
  const codex = row.type === "response_item";
  const msg = codex ? payload : object(row.message);
  const time = string(row.timestamp);
  const role = string(msg.role);
  if (codex && msg.type === "function_call") {
    return [{ kind: "tool", time, callId: string(msg.call_id), name: string(msg.name), text: display(msg.arguments) }];
  }
  if (codex && msg.type === "function_call_output") {
    return [{ kind: "tool", time, callId: string(msg.call_id), output: true, text: display(msg.output) }];
  }
  if (codex && msg.type === "reasoning") {
    return [{ kind: "thinking", time, text: display(msg.summary) }];
  }
  if (role === "toolResult") {
    return [{ kind: "tool", time, callId: string(msg.toolCallId), name: string(msg.toolName),
      output: true, failed: typeof msg.isError === "boolean" ? msg.isError : undefined, text: display(msg.content) }];
  }
  if (role !== "assistant" && role !== "user") return [];
  const blocks = Array.isArray(msg.content) ? msg.content : [msg.content];
  const events: TraceEvent[] = [];
  for (const value of blocks) {
    const block = object(value);
    const type = string(block.type);
    if (typeof value === "string" || ["text","input_text","output_text"].includes(type)) {
      events.push({ kind: role, time, text: typeof value === "string" ? value : string(block.text) });
    } else if (type === "thinking" || type === "redacted_thinking") {
      events.push({ kind: "thinking", time, text: string(block.thinking) || "…" });
    } else if (type === "toolCall" || type === "tool_use") {
      events.push({ kind: "tool", time, name: string(block.name), callId: string(block.id),
        text: display(block.arguments ?? block.input) });
    } else if (type === "tool_result") {
      events.push({ kind: "tool", time, output: true, callId: string(block.tool_use_id),
        text: display(block.content), failed: typeof block.is_error === "boolean" ? block.is_error : undefined });
    } else if (value != null) events.push({ kind: "raw", text: display(value), time });
  }
  return events;
}

export function parseWindow(text: string, start: number, more: boolean) {
  const lines = text.split("\n");
  // Keep large or very dense inputs readable without mounting thousands of nodes.
  const fallback = { events: [] as TraceEvent[], recognized: false, partial: start > 0 || more };
  if (lines.length > 4096) return fallback;
  const events: TraceEvent[] = [];
  let partial = start > 0;
  let recognized = false;
  const counts = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    if (index === 0 && start > 0) continue;
    if (index === lines.length - 1 && more) { partial = true; continue; }
    if (events.length >= 2048) return fallback;
    let items: TraceEvent[] = [];
    try {
      const row = object(JSON.parse(line));
      items = message(row);
      if (items.length) recognized = true;
    } catch { /* Preserve unrecognized lines without inferring roles. */ }
    if (items.length + events.length > 2048) return fallback;
    if (!items.length) items.push({ kind: "raw", text: line });
    for (const item of items) {
      if (item.callId) {
        const key = (item.output ? "out:" : "in:") + item.callId;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      events.push(item);
    }
  }
  const calls = new Map<string, TraceEvent>();
  const visible = events.filter((item) => {
    const id = item.callId;
    if (!id || counts.get("in:" + id) !== 1 || counts.get("out:" + id) !== 1) return true;
    if (!item.output) { calls.set(id, item); return true; }
    const call = calls.get(id);
    if (!call || (item.name && call.name && item.name !== call.name)) return true;
    call.result = item.text;
    call.failed = item.failed;
    return false;
  });
  return { events: visible, recognized, partial };
}
