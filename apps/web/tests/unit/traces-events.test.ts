import { expect, test } from "vitest";
import { parseWindow } from "../../lib/traces/events";

const line = (message: unknown) => JSON.stringify({ type: "message", message });
const call = line({ role: "assistant", content: [{ type: "toolCall", name: "edit", id: "a", arguments: {} }] });
const output = line({ role: "toolResult", toolCallId: "a", isError: true, content: "failed" });
const user = line({ role: "user", content: "修改文件" });

test("Pi pairs only explicit matching IDs and keeps an error visible", () => {
  const parsed = parseWindow([user, call, output].join("\n"), 0, false);
  expect(parsed.events).toEqual([
    expect.objectContaining({ kind: "user", text: "修改文件" }),
    expect.objectContaining({ kind: "tool", result: "failed", failed: true }),
  ]);
});

test("duplicate IDs and reverse order remain separate", () => {
  expect(parseWindow([call, call, output].join("\n"), 0, false).events).toHaveLength(3);
  expect(parseWindow([output, call].join("\n"), 0, false).events).toHaveLength(2);
});

test("Claude Code tool results do not become user text", () => {
  const a = line({ role: "assistant", content: [{ type: "tool_use", id: "b", name: "Read", input: {} }] });
  const b = line({ role: "user", content: [{ type: "tool_result", tool_use_id: "b", content: "ok" }] });
  expect(parseWindow(a + "\n" + b, 0, false).events[0]?.result).toBe("ok");
});

test("Codex response items distinguish messages, reasoning and calls", () => {
  const rows = [
    { type: "message", role: "assistant", content: [{ type: "output_text", text: "hello" }] },
    { type: "reasoning", summary: [] },
    { type: "function_call", call_id: "x", name: "shell", arguments: "{}" },
    { type: "function_call_output", call_id: "x", output: "done" },
  ].map(payload => JSON.stringify({ type: "response_item", payload }));
  const parsed = parseWindow(rows.join("\n"), 0, false);
  expect(parsed.events.map(e => e.kind)).toEqual(["assistant", "thinking", "tool"]);
  expect(parsed.events[2]?.result).toBe("done");
});

test("incomplete lines are deferred and unknown formats fall back to raw", () => {
  expect(parseWindow(user.slice(0, -3), 0, true).recognized).toBe(false);
  expect(parseWindow("tail\n" + user + "\n" + call.slice(0, 20), 20, true).events).toHaveLength(1);
  expect(parseWindow("raw\ninvalid", 0, false).recognized).toBe(false);
  expect(parseWindow(user + "\ninvalid", 0, false).events[1]?.kind).toBe("raw");
  expect(parseWindow((user + "\n").repeat(5000), 0, false).recognized).toBe(false);
});
