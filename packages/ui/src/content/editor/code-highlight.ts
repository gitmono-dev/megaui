import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { bundledLanguages } from "shiki/langs";
import { bundledThemes } from "shiki/themes";

const highlighter = createHighlighterCoreSync({ engine: createJavaScriptRegexEngine(), langs: [], themes: [] });
const theme = "github-light";
const ready = highlighter.loadTheme(bundledThemes[theme]());
const colors: Record<string, string> = {
  "#6A737D": "comment", "#D73A49": "keyword", "#6F42C1": "function", "#032F62": "string",
  "#005CC5": "value", "#E36209": "type", "#22863A": "type",
};

export async function tokenizeCode(source: string, language: string) {
  if (!Object.hasOwn(bundledLanguages, language)) return [];
  await ready;
  if (!highlighter.getLoadedLanguages().includes(language)) {
    await highlighter.loadLanguage(bundledLanguages[language as keyof typeof bundledLanguages]());
  }
  const lines = highlighter.codeToTokensBase(source, { lang: language, theme });
  return lines.flatMap((line) => line.flatMap((token) => {
    const kind = colors[token.color?.toUpperCase() ?? ""];
    if (!kind || !token.content.trim()) return [];
    return [{ start: token.offset, end: token.offset + token.content.length, kind }];
  }));
}

// Paint ranges without splitting Lexical text nodes or writing presentation data to Yjs.
export function paintCode(element: HTMLElement, tokens: Awaited<ReturnType<typeof tokenizeCode>>) {
  const painted: [Highlight, Range][] = [];
  let offset = 0;
  let index = 0;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && index < tokens.length; node = walker.nextNode()) {
    if (node.nodeName === "BR") offset++;
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const limit = offset + (node.nodeValue?.length ?? 0);
    while (index < tokens.length) {
      const token = tokens[index]!;
      if (token.start >= limit) break;
      if (token.end > offset) {
        const name = "mega-code-" + token.kind;
        const group = CSS.highlights.get(name) ?? new Highlight();
        const range = new Range();
        range.setStart(node, Math.max(0, token.start - offset));
        range.setEnd(node, Math.min(limit, token.end) - offset);
        group.add(range);
        if (!CSS.highlights.has(name)) CSS.highlights.set(name, group);
        painted.push([group, range]);
      }
      if (token.end > limit) break;
      index++;
    }
    offset = limit;
  }
  return () => {
    for (const [group, range] of painted) group.delete(range);
  };
}
