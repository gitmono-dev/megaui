import katex from "katex";
import "katex/dist/katex.min.css";

export function formula(source: string) {
  if (source.length > 8192) return null;
  try {
    const html = katex.renderToString(source, {
      displayMode: true,
      throwOnError: true,
      trust: false,
      maxExpand: 500,
      maxSize: 20,
      output: "htmlAndMathml",
    });
    return <div style={{ overflowX: "auto" }} dangerouslySetInnerHTML={{ __html: html }} />;
  } catch {
    return null;
  }
}
