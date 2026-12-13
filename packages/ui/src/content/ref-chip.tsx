"use client";

import * as React from "react";
import { megaGet } from "../query/fetcher";
import type { BlockRefValue, DocRefNotation, RefNodeKind, RefNodeValue } from "@megaui/content";

export const DocReferenceTitles = React.createContext<
  (ReadonlyMap<string, string> & { complete?: boolean }) | undefined
>(undefined);

export function useDocReferenceTitle(ref: RefNodeValue): RefNodeValue {
  const titles = React.useContext(DocReferenceTitles);
  if (ref.kind === "doc" && ref.targetId && titles?.complete && !titles.has(ref.targetId)) {
    return { ...ref, alias: undefined, targetTitle: "…" };
  }
  const title =
    ref.kind === "doc" && ref.targetId ? ref.alias?.trim() || titles?.get(ref.targetId) : undefined;
  return title && title !== ref.targetTitle ? { ...ref, targetTitle: title } : ref;
}

export function useDisplayedBlockRef(value: BlockRefValue, local = false): BlockRefValue {
  const live = !!React.useContext(DocReferenceTitles)?.complete;
  const { targetDocId: doc, targetBlockId: block, status } = value;
  const [resolved, setResolved] = React.useState<BlockRefValue | null>(null);
  const enabled = live && !local && !!doc && !!block && (!status || status === "ok");
  React.useEffect(() => {
    if (!enabled) return;
    let request = 0;
    function refresh(event?: Event) {
      if (event instanceof CustomEvent && event.detail !== doc) return;
      const current = ++request;
      void megaGet<BlockRefValue>(["blocks", "resolve"], { block, doc, exact: "true" })
        .then((next) => {
          if (request === current) setResolved(next);
        })
        .catch(() => {
          if (request === current) setResolved(null);
        });
    }
    refresh();
    window.addEventListener("megaui:source-saved", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      request++;
      window.removeEventListener("megaui:source-saved", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [enabled, doc, block]);
  if (!enabled) return value;
  return resolved?.targetDocId === doc && resolved.targetBlockId === block
    ? resolved
    : { ...value, label: "…", status: "unresolved" };
}

export interface RefChipContract {
  readonly href?: string;
  readonly kind: RefNodeKind;
  readonly megaContent: "ref" | "ref-unresolved";
  readonly tagName: "a" | "span" | "button";
  readonly text: string;
}

function isBracketedRefKind(kind: RefNodeKind): boolean {
  return kind === "doc" || kind === "issue" || kind === "cl";
}

function wikilinkTitle(contract: RefChipContract, notation?: DocRefNotation): string | null {
  if (contract.kind === "doc" && notation === "tag") return null;
  if (!isBracketedRefKind(contract.kind)) return null;
  if (!contract.text.startsWith("[[") || !contract.text.endsWith("]]")) return null;
  return contract.text.slice(2, -2);
}

/** Keeps literal page/entity brackets in document text while limiting link styling to the target title. */
export function ReferenceChip({
  contract,
  nodeKey,
  refTitle,
  notation,
}: {
  readonly contract: RefChipContract;
  readonly nodeKey?: string;
  readonly refTitle?: string;
  readonly notation?: DocRefNotation;
}): React.JSX.Element {
  const title = wikilinkTitle(contract, notation);
  const props: Record<string, unknown> = {
    "data-mega-content": contract.megaContent,
    "data-ref-kind": contract.kind,
    "data-ref-notation": notation,
  };
  if (nodeKey) props["data-node-key"] = nodeKey;
  if (refTitle) props["data-ref-title"] = refTitle;
  if (contract.tagName === "a" && contract.href) props.href = contract.href;
  if (contract.tagName === "button") props.type = "button";
  const trigger = React.createElement(contract.tagName, props, title ?? contract.text);

  if (title === null) return trigger;
  return (
    <>
      <span aria-hidden="true" data-mega-content="ref-bracket">[[</span>
      {trigger}
      <span aria-hidden="true" data-mega-content="ref-bracket">]]</span>
    </>
  );
}
