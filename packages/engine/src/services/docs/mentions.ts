// megaui-only (Docs): locate plain-text mentions and rewrite selected ranges.
type Node = {
  type?: string;
  text?: string;
  children?: Node[];
  blockId?: string;
  format?: number;
  version?: number;
  ref?: { kind: "doc"; targetId: string; targetTitle: string; alias?: string };
};

function eligible(node: Node) {
  return node.type === "text" && typeof node.text === "string" && !((node.format ?? 0) & 16);
}

function skip(node: Node) {
  return [
    "mega-code-block",
    "code",
    "link",
    "autolink",
    "mega-ref",
    "mega-block-ref",
    "mega-embed",
    "mega-roam-macro",
  ].includes(node.type ?? "");
}

// Keep offsets in UTF-16 units so preview keys still point into the original text.
function literalRanges(text: string) {
  const spans: { start: number; end: number }[] = [];
  const closing: Record<string, string> = { "[[": "]]", "{{": "}}", "((": "))", "\x60": "\x60" };
  const stack: string[] = [];
  let start = 0;
  for (const match of text.matchAll(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|\x60/g)) {
    const token = match[0];
    if (token === stack.at(-1)) {
      stack.pop();
      if (!stack.length) spans.push({ start, end: match.index + token.length });
    } else if (closing[token] && stack.at(-1) !== "\x60") {
      if (!stack.length) start = match.index;
      stack.push(closing[token]);
    }
  }
  if (stack.length) spans.push({ start, end: text.length });
  return spans;
}

export function plainRuns(body: string) {
  const runs: string[] = [];
  function visit(node: Node) {
    if (!node || skip(node)) return;
    if (eligible(node)) {
      const text = node.text!;
      let from = 0;
      for (const { start, end } of literalRanges(text)) {
        runs.push(text.slice(from, start));
        from = end;
      }
      runs.push(text.slice(from));
    }
    node.children?.forEach(visit);
  }
  try {
    visit(JSON.parse(body).root);
  } catch {
    return [];
  }
  return runs;
}

export function documentMentions(
  body: string,
  target: { id: string; title: string },
  selection?: ReadonlySet<string>,
) {
  const root = JSON.parse(body) as { root: Node };
  const items: { key: string; blockId: string; snippet: string; path: string[] }[] = [];
  const escaped = target.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escaped, "giu");
  let converted = 0;
  function visit(node: Node, path: string, owner: string, trail: string[]): Node[] {
    if (skip(node)) return [node];
    if (node.children) {
      const summary = node.blockId
        ? node.children
            .filter(eligible)
            .map((child) => child.text)
            .join("")
            .trim()
            .slice(0, 120)
        : "";
      node.children = node.children.flatMap((child, i) =>
        visit(
          child,
          path + "." + i,
          node.blockId ?? owner,
          child.blockId && node.blockId ? [...trail, summary || "…"] : trail,
        ),
      );
    }
    if (!eligible(node) || !owner || !target.title.trim()) return [node];
    const text = node.text!;
    let from = 0;
    const parts: Node[] = [];
    const excluded = literalRanges(text);
    let span = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      const key = path + "@" + start;
      while (span < excluded.length && excluded[span]!.end <= start) span++;
      if (span < excluded.length && excluded[span]!.start < end) continue;
      if (
        (/[a-z0-9_]/i.test(text[start - 1] ?? "") && /^[a-z0-9_]/i.test(match[0])) ||
        (/[a-z0-9_]$/i.test(match[0]) && /[a-z0-9_]/i.test(text[end] ?? ""))
      )
        continue;
      items.push({
        key,
        blockId: owner,
        path: trail,
        snippet: text.slice(Math.max(0, start - 48), end + 48),
      });
      if (!selection?.has(key)) continue;
      if (start > from) parts.push({ ...node, text: text.slice(from, start) });
      parts.push({
        type: "mega-ref",
        version: 1,
        ref: {
          kind: "doc",
          targetId: target.id,
          targetTitle: target.title,
          ...(match[0] === target.title ? {} : { alias: match[0] }),
        },
      });
      from = end;
      converted++;
    }
    if (!parts.length) return [node];
    if (from < text.length) parts.push({ ...node, text: text.slice(from) });
    return parts;
  }
  visit(root.root, "r", "", []);
  return { items, converted, body: converted ? JSON.stringify(root) : body };
}
