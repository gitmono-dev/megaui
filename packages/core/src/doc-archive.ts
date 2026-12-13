import { generateBlockId } from "./block-id";
import type { Doc } from "./types";
import type { CopyNode } from "./doc-copy";

export type ArchivePage = Pick<Doc, "id" | "title" | "body">;
export function exportPages(docs: readonly ArchivePage[]) {
  return JSON.stringify(
    { format: "megaui.pages/1", pages: docs.map(({ id, title, body }) => ({ id, title, body })) },
    null,
    2,
  );
}

type RoamRow = {
  uid?: string;
  title?: string;
  string?: string;
  children?: RoamRow[];
  open?: boolean;
};
const node = (type: string) => ({ type, version: 1, direction: null, format: "", indent: 0 });
const text = (value: string) => ({
  ...node("text"),
  format: 0,
  detail: 0,
  style: "",
  mode: "normal",
  text: value,
});

export function importPages(json: string): ArchivePage[] {
  const input = JSON.parse(json);
  if (input?.format === "megaui.pages/1" && Array.isArray(input.pages)) {
    if (
      !input.pages.length ||
      input.pages.some(
        (p: ArchivePage) =>
          !p ||
          typeof p.title !== "string" ||
          typeof p.body !== "string" ||
          typeof p.id !== "string" ||
          !Array.isArray(JSON.parse(p.body)?.root?.children),
      )
    )
      throw new Error("Invalid page");
    return input.pages.map(({ id, title, body }: ArchivePage) => ({ id, title, body }));
  }
  if (!Array.isArray(input) || !input.length) throw new Error("Invalid archive");
  const owners = new Map<string, { doc: string; id: string; label: string }>();
  const titles = new Map<string, string>();
  const ids = new Map<RoamRow, string>();
  function index(rows: RoamRow[], doc: string, depth: number) {
    if (depth > 80 || !Array.isArray(rows)) throw new Error("Invalid outline");
    for (const row of rows) {
      if (typeof row.string !== "string" || (row.uid && owners.has(row.uid)))
        throw new Error("Invalid block");
      const id = generateBlockId();
      ids.set(row, id);
      if (row.uid) owners.set(row.uid, { doc, id, label: row.string.slice(0, 120) || "…" });
      index(row.children ?? [], doc, depth + 1);
    }
  }
  const pages: RoamRow[] = input;
  for (const page of pages) {
    if (!page.title || typeof page.title !== "string" || titles.has(page.title))
      throw new Error("Invalid page title");
    const id = page.uid || generateBlockId();
    titles.set(page.title, id);
    index(page.children ?? [], id, 0);
  }
  function convert(row: RoamRow): CopyNode {
    const children: CopyNode[] = [];
    const source = row.string!;
    let cursor = 0;
    if (!source.includes("\x60") && !source.includes("{{")) {
      for (const match of source.matchAll(/\[\[([^\]]+)\]\]|\(\(([^()]+)\)\)/g)) {
        const target = match[1] && titles.get(match[1]);
        const block = match[2] ? owners.get(match[2]) : null;
        if (!target && !block) continue;
        if (match.index > cursor) children.push(text(source.slice(cursor, match.index)));
        if (target)
          children.push({
            ...node("mega-ref"),
            ref: { kind: "doc", targetId: target, targetTitle: match[1] },
          });
        if (block)
          children.push({
            ...node("mega-block-ref"),
            blockRef: {
              targetDocId: block.doc,
              targetBlockId: block.id,
              label: block.label,
              status: "ok",
            },
          });
        cursor = match.index + match[0].length;
      }
    }
    if (cursor < source.length) children.push(text(source.slice(cursor)));
    return {
      ...node("mega-block"),
      variant: "text",
      collapsed: row.open === false,
      blockId: ids.get(row),
      children: [...children, ...(row.children ?? []).map(convert)],
    };
  }
  return pages.map((page) => ({
    id: titles.get(page.title!)!,
    title: page.title!,
    body: JSON.stringify({
      root: { ...node("root"), children: (page.children ?? []).map(convert) },
    }),
  }));
}
