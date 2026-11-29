// megaui-only (WA-09): client-safe projection of Lexical comment bodies.
// Mirrors `@megaui/engine` `plainTextFromCommentBody` without importing the
// engine graph into client bundles (Next.js module boundary).

type LexWalkNode = {
  type?: unknown;
  text?: unknown;
  children?: unknown;
  ref?: { targetTitle?: unknown };
  language?: unknown;
};

/** Flatten Lexical editor-state JSON (or raw plain text) to visible text. */
export function plainTextFromCommentBody(bodyJson: string): string {
  try {
    const parsed = JSON.parse(bodyJson) as { root?: unknown };
    const parts: string[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const record = node as LexWalkNode;
      if (record.type === "mega-ref") {
        if (typeof record.ref?.targetTitle === "string") parts.push(record.ref.targetTitle);
        return;
      }
      if (typeof record.text === "string") parts.push(record.text);
      if (Array.isArray(record.children)) {
        for (const child of record.children) walk(child);
      }
    };
    walk(parsed.root);
    return parts.join("").trim();
  } catch {
    return bodyJson.trim();
  }
}

/** Preserve line boundaries from plain-text comments stored as Lexical blocks. */
export function markdownFromCommentBody(bodyJson: string): string {
  try {
    const parsed = JSON.parse(bodyJson) as { root?: { children?: unknown[] } };
    if (!Array.isArray(parsed.root?.children)) return bodyJson;
    const textOf = (node: unknown): string => {
      if (!node || typeof node !== "object") return "";
      const record = node as LexWalkNode;
      if (record.type === "mega-ref") return typeof record.ref?.targetTitle === "string" ? record.ref.targetTitle : "";
      if (record.type === "linebreak") return "\n";
      const text = (typeof record.text === "string" ? record.text : "")
        + (Array.isArray(record.children) ? record.children.map(textOf).join("") : "");
      if (record.type === "mega-code-block" || record.type === "code") {
        const fenceLength = Array.from(text.matchAll(/`+/g)).reduce((length, match) => Math.max(length, match[0].length + 1), 3);
        const fence = "`".repeat(fenceLength);
        const language = typeof record.language === "string" ? record.language.replace(/[^\w+#-]/g, "") : "";
        return `${fence}${language}\n${text.replace(/\n$/, "")}\n${fence}`;
      }
      return text;
    };
    return parsed.root.children.map(textOf).join("\n");
  } catch {
    return bodyJson;
  }
}
