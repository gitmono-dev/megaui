"use client";

import { Fragment, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { parseRefs } from "@megaui/core";
import { MegaCodeBlock } from "@megaui/ui/code-view";
import { useTranslation } from "@/hooks/use-translation";
import styles from "./markdown-content.module.css";

function renderTextWithRefs(text: string, workspaceBase: string): ReactNode {
  const tokens = parseRefs(text);
  if (tokens.length === 1 && tokens[0]?.kind === "plain") {
    return text;
  }
  return tokens.map((token, idx) => {
    if (token.kind === "user") {
      return (
        <a
          key={`${idx}-${token.username}`}
          className={styles.mentionChip}
          data-mega-content="ref"
          data-ref-kind="user"
          href={`${workspaceBase}/dm/${encodeURIComponent(token.username)}`}
        >
          @{token.username}
        </a>
      );
    }
    if (token.kind === "issue") {
      return (
        <a key={`${idx}-issue-${token.number}`} href={`${workspaceBase}/issues/${token.number}`}>
          #{token.number}
        </a>
      );
    }
    if (token.kind === "cl") {
      const ref = token.publicId ?? String(token.number);
      return (
        <a key={`${idx}-cl-${ref}`} href={`${workspaceBase}/cls/${encodeURIComponent(ref)}`}>
          !{ref}
        </a>
      );
    }
    return <Fragment key={idx}>{token.raw}</Fragment>;
  });
}

function decorateChildren(children: ReactNode, workspaceBase: string): ReactNode {
  if (typeof children === "string") {
    return renderTextWithRefs(children, workspaceBase);
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) =>
      typeof child === "string" ? <Fragment key={idx}>{renderTextWithRefs(child, workspaceBase)}</Fragment> : child,
    );
  }
  return children;
}

export function createMarkdownComponents(workspaceBase = "/en/workspace"): Components {
  return {
    pre({ node, children, ...props }) {
      const code = node?.children[0];
      if (code?.type !== "element" || code.tagName !== "code" || code.children.some(child => child.type !== "text")) {
        return <pre {...props}>{children}</pre>;
      }
      const classes: unknown = code.properties.className;
      const names: unknown[] = Array.isArray(classes) ? classes : typeof classes === "string" ? classes.split(/\s+/) : [];
      const languageClass = names.find(name => typeof name === "string" && name.startsWith("language-"));
      const language = typeof languageClass === "string" ? languageClass.slice("language-".length) || undefined : undefined;
      const text = code.children.map(child => child.type === "text" ? child.value : "").join("");
      return <MegaCodeBlock language={language} text={text} />;
    },
    p({ children }) {
      return <p>{decorateChildren(children, workspaceBase)}</p>;
    },
    li({ children }) {
      return <li>{decorateChildren(children, workspaceBase)}</li>;
    },
    blockquote({ children }) {
      return <blockquote>{decorateChildren(children, workspaceBase)}</blockquote>;
    },
  };
}

/** Shared fenced and indented code rendering; inline code stays inline. */
export const markdownComponents: Components = createMarkdownComponents();

export function MarkdownContent({ text, workspaceBase }: { readonly text: string; readonly workspaceBase?: string }) {
  const { locale } = useTranslation();
  const base = workspaceBase ?? `/${locale}/workspace`;
  return (
    <div className={styles.content}>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={createMarkdownComponents(base)}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
