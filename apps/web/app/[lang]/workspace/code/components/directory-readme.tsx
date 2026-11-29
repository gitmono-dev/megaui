"use client";

import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { markdownComponents } from "@/components/markdown-content";
import styles from "./directory-readme.module.css";
import { codeImageUrl, isPreviewableImage } from "./image-path";

export function DirectoryReadme({ markdown, path, workspaceBase }: { markdown: string; path: string; workspaceBase: string }) {
  return <article className={styles.markdown} data-mega-code="readme">
    <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents} urlTransform={(url, key) => {
      const safe = defaultUrlTransform(url);
      if (!safe || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(safe)) return safe;
      try {
        const dir = path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
        const base = new URL(`https://code.local/${dir ? `${dir}/` : ""}`);
        const target = new URL(safe, base);
        if (key === "src") {
          const repoPath = decodeURIComponent(target.pathname).replace(/^\/+/, "");
          return isPreviewableImage(repoPath) ? codeImageUrl(repoPath) : "";
        }
        return `${workspaceBase}/code${target.pathname}${target.search}${target.hash}`;
      } catch { return ""; }
    }}>{markdown}</ReactMarkdown>
  </article>;
}
