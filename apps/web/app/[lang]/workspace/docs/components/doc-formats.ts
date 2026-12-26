import { generateBlockId, importPages, type ArchivePage, type CopyNode } from "@megaui/core";

type Part = CopyNode & {
  format?: number | string;
  todoChecked?: boolean;
  language?: string;
  listKind?: string;
};
type Row = { uid: string; string: string; open: boolean; children: Row[] };
const base = (type: string) => ({ type, version: 1, indent: 0, direction: null, format: "" });
const text = (value: string, format = 0) => ({
  ...base("text"),
  format,
  detail: 0,
  mode: "normal",
  style: "",
  text: value,
});
const fence = String.fromCharCode(96).repeat(3);

export function markdownPage(title: string, source: string): ArchivePage {
  const root = { ...base("root"), children: [] as Part[] };
  const stack: { indent: number; children: Part[] }[] = [{ indent: -1, children: root.children }];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    const indent = line.match(/^\s*/)![0].replaceAll("\t", "  ").length;
    while (stack.length > 1 && stack.at(-1)!.indent >= indent) stack.pop();
    if (stack.length > 80) throw Error("Outline too deep");
    const parent = stack.at(-1)!.children;
    const value = line.trimStart();
    const blockId = generateBlockId();
    if (value.startsWith(fence)) {
      const code = [];
      while (++i < lines.length && lines[i]!.trim() !== fence)
        code.push(lines[i]!.slice(Math.min(indent, lines[i]!.match(/^ */)![0].length)));
      if (i === lines.length) throw Error("Unclosed code block");
      parent.push({
        ...base("mega-code-block"),
        blockId,
        language: value.slice(3).trim(),
        children: [text(code.join("\n"))],
      });
      continue;
    }
    if (value.trim() === "---") {
      parent.push({ ...base("mega-hr-block"), blockId, children: [] });
      continue;
    }
    const match = /^(?:(#{1,3}|>|[-+*]|\d+\.)\s+)?(?:\[([ xX])\]\s+)?(.*)$/.exec(value)!;
    const [, prefix, todo, lineText] = match;
    const variant = todo
      ? "todo"
      : prefix?.startsWith("#")
        ? "h" + prefix.length
        : prefix === ">"
          ? "quote"
          : "text";
    const children: Part[] = [];
    const body = lineText ?? "";
    let pos = 0;
    for (const span of body.matchAll(/(\*\*|~~|__|\x60|\*)(.+?)\1/g)) {
      if (span.index > pos) children.push(text(body.slice(pos, span.index)));
      children.push(
        text(
          span[2]!,
          span[1] === "**" || span[1] === "__"
            ? 1
            : span[1] === "*"
              ? 2
              : span[1] === "~~"
                ? 4
                : 16,
        ),
      );
      pos = span.index + span[0].length;
    }
    if (pos < body.length) children.push(text(body.slice(pos)));
    parent.push({
      ...base("mega-block"),
      blockId,
      variant,
      todoChecked: todo?.toLowerCase() === "x",
      ...(prefix?.endsWith(".") ? { listKind: "ordered" } : {}),
      children,
    });
    stack.push({ indent, children });
  }
  if (!root.children.length) throw Error("Empty document");
  return { id: generateBlockId(), title, body: JSON.stringify({ root }) };
}

function inline(node: Part, pageId: string): string {
  if (node.blockId) return "";
  if (node.type === "linebreak") return "\n";
  if (node.type === "mega-ref") return "[[" + (node.ref?.targetTitle ?? "") + "]]";
  if (node.type === "mega-block-ref")
    return (
      "((" +
      (node.blockRef?.targetDocId ?? pageId) +
      "_" +
      (node.blockRef?.targetBlockId ?? "") +
      "))"
    );
  let value = node.text ?? node.children?.map((child) => inline(child, pageId)).join("") ?? "";
  if (typeof node.format === "number") {
    for (const [bit, marker] of [
      [16, String.fromCharCode(96)],
      [4, "~~"],
      [2, "*"],
      [1, "**"],
    ] as const)
      if (node.format & bit) value = marker + value + marker;
  }
  return value;
}

function rows(nodes: Part[], id: string, markdown = false): Row[] {
  let position = 0;
  return nodes.map((node) => {
    position = node.listKind === "ordered" ? position + 1 : 0;
    const children = node.children ?? [];
    const prefix =
      node.variant === "todo"
        ? node.todoChecked
          ? "[x] "
          : "[ ] "
        : node.variant === "quote"
          ? "> "
          : /^h[123]$/.test(node.variant ?? "")
            ? "#".repeat(Number(node.variant![1])) + " "
            : "";
    const body = children.map((child) => inline(child, id)).join("");
    const string =
      node.type === "mega-code-block"
        ? fence + (node.language ?? "") + "\n" + body + "\n" + fence
        : node.type === "mega-hr-block"
          ? "---"
          : prefix + body;
    return {
      uid: id + "_" + (node.blockId ?? generateBlockId()),
      string: markdown && position ? position + ". " + string : string,
      open: !node.collapsed,
      children: rows(
        children.filter((n) => n.blockId),
        id,
        markdown,
      ),
    };
  });
}

export function roamPages(pages: ArchivePage[]) {
  return pages.map((page) => ({
    uid: page.id,
    title: page.title,
    children: rows(JSON.parse(page.body).root.children, page.id),
  }));
}
export function asMarkdown(page: ArchivePage) {
  const lines: string[] = [];
  function emit(row: Row, depth: number) {
    const pad = "  ".repeat(depth);
    const prefix =
      row.string.startsWith(fence) || row.string === "---" || /^(#{1,3}|>|\d+\.) /.test(row.string)
        ? ""
        : "- ";
    lines.push(pad + prefix + row.string.replaceAll("\n", "\n" + pad));
    row.children.forEach((child) => emit(child, depth + 1));
  }
  rows(JSON.parse(page.body).root.children, page.id, true).forEach((row) => emit(row, 0));
  return lines.join("\n");
}

// A data-only reader for nested Roam page maps. Tagged literals and executable forms are rejected.
export function fromEdn(source: string) {
  let pos = 0;
  const token = /\s*(?:,\s*)?("(?:[^"\\]|\\.)*"|:[\w./-]+|true|false|nil|-?\d+(?:\.\d+)?|[{}[\]])/y;
  function parse(depth: number): unknown {
    if (depth > 170) throw Error("EDN too deep");
    token.lastIndex = pos;
    const value = token.exec(source)?.[1];
    if (!value) throw Error("Invalid EDN");
    pos = token.lastIndex;
    if (value === "[" || value === "{") {
      const items: unknown[] = [];
      const end = value === "[" ? "]" : "}";
      while (!/^[\s,]*[\]}]/.test(source.slice(pos))) items.push(parse(depth + 1));
      const close = /^[\s,]*([\]}])/.exec(source.slice(pos))!;
      if (close[1] !== end) throw Error("Invalid EDN bracket");
      pos += close[0].length;
      if (value === "[") return items;
      if (items.length % 2) throw Error("Invalid map");
      const fields = Object.create(null);
      for (let i = 0; i < items.length; i += 2) {
        const name = String(items[i]).replace(/^:(?:block\/|node\/)?/, "");
        if (["uid", "title", "string", "open", "children"].includes(name))
          fields[name] = items[i + 1];
      }
      return fields;
    }
    if (value.startsWith(":")) return value;
    return value === "nil" ? null : JSON.parse(value);
  }
  const data = parse(0);
  if (source.slice(pos).trim()) throw Error("Trailing EDN");
  return importPages(JSON.stringify(data));
}
export function toEdn(pages: ArchivePage[]) {
  const quote = JSON.stringify;
  function row(node: Row): string {
    return (
      "{:block/uid " +
      quote(node.uid) +
      " :block/string " +
      quote(node.string) +
      " :block/open " +
      node.open +
      " :block/children [" +
      node.children.map(row).join(" ") +
      "]}"
    );
  }
  return (
    "[" +
    roamPages(pages)
      .map(
        (page) =>
          "{:block/uid " +
          quote(page.uid) +
          " :node/title " +
          quote(page.title) +
          " :block/children [" +
          page.children.map(row).join(" ") +
          "]}",
      )
      .join("\n") +
    "]"
  );
}
