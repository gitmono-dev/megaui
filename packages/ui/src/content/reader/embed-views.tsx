"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { en, zhCN } from "@megaui/i18n";

export type InlineSource = { id: string; block: string; target: HTMLDivElement };
export const InlineEmbedContext = createContext<{
  active: InlineSource | null;
  change: (source: InlineSource | null) => void;
  unavailable: string[];
} | null>(null);

type Part = { text?: string; blockId?: string; children?: Part[] };
export function embedView(body: string, id: string) {
  let path: string[] = [];
  let children: Part[] = [];
  function visit(node: Part, trail: string[]) {
    if (node.blockId === id) {
      path = trail;
      children = node.children?.filter((n) => n.blockId) ?? [];
      return;
    }
    const text = node.children
      ?.filter((n) => !n.blockId)
      .map((n) => n.text ?? "")
      .join("")
      .trim();
    for (const child of node.children ?? [])
      visit(child, node.blockId ? [...trail, text || "…"] : trail);
  }
  try {
    const doc = JSON.parse(body);
    visit(doc.root, []);
    return {
      path,
      children: children.length
        ? JSON.stringify({ ...doc, root: { ...doc.root, children } })
        : null,
    };
  } catch {
    return { path, children: null };
  }
}

export function EmbedViews({
  id,
  block,
  body,
  editable,
  render,
  children,
}: {
  id: string;
  block: string;
  body: string;
  editable: boolean;
  render: (body: string) => ReactNode;
  children: ReactNode;
}) {
  const controls = useContext(InlineEmbedContext);
  const [view, setView] = useState("block");
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const live = !!controls?.active && controls.active.target === target;
  const change = controls?.change;
  useEffect(() => {
    if (live && !editable) change?.(null);
    return () => {
      if (live) change?.(null);
    };
  }, [change, live, editable]);
  const labels = (
    typeof document !== "undefined" && document.documentElement.lang.startsWith("zh") ? zhCN : en
  ).workspace.docs;
  const info = view === "block" ? null : embedView(body, block);
  return (
    <>
      <div contentEditable={false} data-mega-content="embed-views">
        {!live && (
          <details>
            <summary>
              {view === "block"
                ? labels.embedBlock
                : view === "path"
                  ? labels.embedPath
                  : labels.embedChildren}{" "}
              ▾
            </summary>
            {[
              ["block", labels.embedBlock],
              ["path", labels.embedPath],
              ["children", labels.embedChildren],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={(e) => {
                  setView(key!);
                  e.currentTarget.closest("details")?.removeAttribute("open");
                }}
              >
                {label}
              </button>
            ))}
          </details>
        )}
        {editable &&
          controls &&
          !controls.unavailable.includes(id) &&
          (!controls.active || live) && (
            <button
              type="button"
              onClick={() => {
                if (target) controls.change(live ? null : { id, block, target });
              }}
            >
              {live ? labels.endEdit : labels.editSource}
            </button>
          )}
      </div>
      <div
        ref={setTarget}
        data-mega-content="outliner"
        data-inline-editor=""
        hidden={!live}
        contentEditable={false}
      />
      {!live && (
        <>
          {view === "path" && <small>{info?.path.join(" › ")}</small>}
          {view === "children" ? (info?.children ? render(info.children) : "∅") : children}
        </>
      )}
    </>
  );
}
