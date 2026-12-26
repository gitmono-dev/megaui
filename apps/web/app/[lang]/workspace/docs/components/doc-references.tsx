"use client";

import Link from "next/link";
import styles from "./doc-tools.module.css";
import { InlineEmbedContext } from "@megaui/ui/content/editor";
import { useTranslation } from "@/hooks/use-translation";
import { Fragment, useState, useContext, useEffect } from "react";

import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

function EditBacklink({item}:{item:DocLinkedRefItem}) {
  const controls=useContext(InlineEmbedContext);
  const [target,setTarget]=useState<HTMLDivElement|null>(null);
  const {t}=useTranslation();
  const live=!!target && controls?.active?.target===target;
  const change=controls?.change;
  useEffect(()=>()=>{if(live)change?.(null);},[live,change]);
  if(!controls||controls.unavailable.includes(item.sourceId)||!item.sourceBlockId)return null;
  return <div>
    {(!controls.active||live)&&<button type="button" onClick={()=>{
      if(target&&item.sourceBlockId)controls.change(live?null:{id:item.sourceId,block:item.sourceBlockId,target});
    }}>{live?t.workspace.docs.endEdit:t.workspace.docs.editSource}</button>}
    <div ref={setTarget} data-mega-content="outliner" data-inline-editor="" hidden={!live}/>
  </div>
}

export interface DocLinkedRefItem {
  contextSummary: string | null;
  href: string;
  sourceBlockId?: string;
  sourceId: string;
  sourcePath?: string[];
  sourceTitle: string;
  sourceType: string;
  targetBlockId?: string;
  targetBlockSummary?: string;
}

export interface DocUnlinkedRefItem {
  kind: "doc" | "issue" | "cl";
  targetId: string;
  targetTitle: string;
}

export interface DocReferencesLabels {
  filter?: string;
  clear?: string;
  empty: string;
  title: string;
  typeCl: string;
  typeDoc: string;
  typeIssue: string;
  typeOther: string;
  unlinkedEmpty: string;
  unlinkedTitle: string;
}

export interface DocReferencesProps {
  labels: DocReferencesLabels;
  linked?: readonly DocLinkedRefItem[];
  linkedPending: boolean;
  loadingLabel: string;
  unlinked?: readonly DocUnlinkedRefItem[];
  unlinkedPending: boolean;
  workspaceBase: string;
}

function resolveWorkspaceHref(workspaceBase: string, href: string): string {
  const path = href.startsWith("/") ? href : `/${href}`;
  return `${workspaceBase}${path}`;
}

function resolveSourceTitleHref(
  workspaceBase: string,
  sourceType: string,
  sourceId: string,
  fallbackHref: string,
): string {
  if (sourceType === "doc") {
    return `${workspaceBase}/docs/${encodeURIComponent(sourceId)}`;
  }
  return resolveWorkspaceHref(workspaceBase, fallbackHref);
}

function nonEmptySummary(value: string | null | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

interface GroupedLinkedReference {
  href: string;
  items: DocLinkedRefItem[];
  sourceId: string;
  sourceTitle: string;
  sourceType: string;
}

function groupLinkedReferences(items: readonly DocLinkedRefItem[]): GroupedLinkedReference[] {
  const sources = new Map<string, GroupedLinkedReference>();
  for (const item of items) {
    const key = `${item.sourceType}:${item.sourceId}`;
    const source = sources.get(key);
    if (source) {
      source.items.push(item);
    } else {
      sources.set(key, {
        href: item.href,
        items: [item],
        sourceId: item.sourceId,
        sourceTitle: item.sourceTitle,
        sourceType: item.sourceType,
      });
    }
  }
  return [...sources.values()];
}

function unlinkedHref(workspaceBase: string, item: DocUnlinkedRefItem): string {
  switch (item.kind) {
    case "doc":
      return `${workspaceBase}/docs/${encodeURIComponent(item.targetId)}`;
    case "issue":
      return `${workspaceBase}/issues/${encodeURIComponent(item.targetId)}`;
    case "cl":
      return `${workspaceBase}/cls/${encodeURIComponent(item.targetId)}`;
    default: {
      const _exhaustive: never = item.kind;
      throw new Error(`unhandled unlinked kind: ${_exhaustive}`);
    }
  }
}

function unlinkedTypeLabel(kind: DocUnlinkedRefItem["kind"], labels: DocReferencesLabels): string {
  switch (kind) {
    case "doc":
      return labels.typeDoc;
    case "issue":
      return labels.typeIssue;
    case "cl":
      return labels.typeCl;
    default: {
      const _exhaustive: never = kind;
      return labels.typeOther;
    }
  }
}

const listStyle = {
  display: "grid",
  gap: MEGA_SPACING_TOKENS[5],
  listStyle: "none",
  margin: 0,
  padding: 0,
} as const;

const itemListStyle = {
  display: "grid",
  gap: MEGA_SPACING_TOKENS[3],
  listStyle: "none",
  margin: `${MEGA_SPACING_TOKENS[3]} 0 0`,
  padding: `0 0 0 ${MEGA_SPACING_TOKENS[6]}`,
} as const;

const itemRowStyle = {
  display: "grid",
  gap: MEGA_SPACING_TOKENS[1],
} as const;

const pathStyle = {
  color: MEGA_TOKENS.muted,
  fontSize: "calc(var(--mega-density-font-size) - 2px)",
  lineHeight: 1.4,
} as const;

const itemLinkStyle = {
  color: MEGA_TOKENS.text,
  display: "grid",
  gap: MEGA_SPACING_TOKENS[1],
  textDecoration: "none",
} as const;

const summaryStyle = {
  color: MEGA_TOKENS.text,
  fontSize: "var(--mega-density-font-size)",
  lineHeight: 1.5,
} as const;

const targetSummaryStyle = {
  color: MEGA_TOKENS.muted,
  fontSize: "calc(var(--mega-density-font-size) - 1px)",
  lineHeight: 1.5,
} as const;

/** Linked / Unlinked references below the outliner and above comments. */
export function DocReferences({
  labels,
  linked,
  linkedPending,
  loadingLabel,
  unlinked,
  unlinkedPending,
  workspaceBase,
}: DocReferencesProps) {
  const [filter, setFilter] = useState("");
  const [closed, setClosed] = useState<string[]>([]);
  const needle = filter.toLowerCase().trim();
  const matches = (Array.isArray(linked) ? linked : []).filter(
    (item) =>
      !needle ||
      [
        item.sourceTitle,
        item.contextSummary,
        item.targetBlockSummary,
        ...(item.sourcePath ?? []),
      ].some((text) => text?.toLowerCase().includes(needle)),
  );
  const linkedItems = groupLinkedReferences(matches);
  const unlinkedItems = Array.isArray(unlinked) ? unlinked : [];

  return (
    <>
      <section data-mega-docs="linked-refs" className={styles.references}>
        <h2>{labels.title}</h2>
        {!!linked?.length && labels.filter && <div className={styles.bar}>
          <input type="search" aria-label={labels.filter} placeholder={labels.filter} value={filter} onChange={event=>setFilter(event.target.value)}/>
          <output>{matches.length} / {linked.length}</output>
          {filter && <button type="button" onClick={()=>setFilter("")}>{labels.clear}</button>}
        </div>}
        {linkedPending ? <p>{loadingLabel}</p> : null}
        {!linkedPending && linkedItems.length === 0 ? (
          <p>{labels.empty}</p>
        ) : null}
        {linkedItems.length > 0 ? (
          <ul style={listStyle}>
            {linkedItems.map((group) => (
              <li data-mega-docs="linked-ref" key={`${group.sourceType}:${group.sourceId}`}>
                <button type="button" aria-label={group.sourceTitle} aria-expanded={!!needle||!closed.includes(group.sourceType+":"+group.sourceId)}
                  disabled={!!needle} style={{border:0,background:"transparent",color:"inherit",cursor:"pointer"}}
                  onClick={()=>{
                    const id=group.sourceType+":"+group.sourceId;
                    setClosed(closed.includes(id)?closed.filter(item=>item!==id):[...closed,id]);
                  }}>{!needle&&closed.includes(group.sourceType+":"+group.sourceId)?"▸":"▾"}</button>
                <Link
                  data-mega-docs="linked-ref-title"
                  href={resolveSourceTitleHref(workspaceBase, group.sourceType, group.sourceId, group.href)}
                  style={{ color: MEGA_TOKENS.accent, textDecoration: "none" }}
                >
                  {group.sourceTitle}
                  {group.items.length > 1 ? (
                    <sup
                      style={{ fontSize: "0.75em", lineHeight: 0, marginLeft: MEGA_SPACING_TOKENS[3], verticalAlign: "super" }}
                    >
                      {group.items.length}
                    </sup>
                  ) : null}
                </Link>
                <ul style={!needle&&closed.includes(group.sourceType+":"+group.sourceId)?{display:"none"}:itemListStyle}>
                  {group.items.map((refItem, index) => {
                    const contextText = nonEmptySummary(refItem.contextSummary);
                    const targetText = nonEmptySummary(refItem.targetBlockSummary);
                    const hasSummaries = Boolean(contextText || targetText);
                    const pathSegments = Array.isArray(refItem.sourcePath) ? refItem.sourcePath : [];
                    return (
                      <li data-mega-docs="linked-ref-item" key={index} style={itemRowStyle}>
                        {pathSegments.length > 0 ? (
                          <div data-mega-docs="linked-ref-path" style={pathStyle}>
                            {pathSegments.map((segment, segIndex) => (
                              <Fragment key={segIndex}>
                                {segIndex > 0 ? <span aria-hidden="true"> › </span> : null}
                                <span>{segment}</span>
                              </Fragment>
                            ))}
                          </div>
                        ) : null}
                        <Link
                          data-mega-docs="linked-ref-item-link"
                          href={resolveWorkspaceHref(workspaceBase, refItem.href)}
                          style={itemLinkStyle}
                        >
                          {hasSummaries ? (
                            <>
                              {contextText ? (
                                <span data-mega-docs="linked-ref-summary" style={summaryStyle}>
                                  {contextText}
                                </span>
                              ) : null}
                              {contextText && targetText ? " " : null}
                              {targetText ? (
                                <span data-mega-docs="linked-ref-summary" style={targetSummaryStyle}>
                                  {targetText}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            refItem.sourceTitle
                          )}
                        </Link>
                        {refItem.sourceType==="doc"&&refItem.sourceBlockId&&<EditBacklink item={refItem}/>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section data-mega-docs="unlinked-refs" className={styles.references}>
        <h2>{labels.unlinkedTitle}</h2>
        {unlinkedPending ? <p>{loadingLabel}</p> : null}
        {!unlinkedPending && unlinkedItems.length === 0 ? (
          <p>{labels.unlinkedEmpty}</p>
        ) : null}
        {unlinkedItems.length > 0 ? (
          <ul style={listStyle}>
            {unlinkedItems.map((item) => (
              <li data-mega-docs="unlinked-ref" key={`${item.kind}:${item.targetId}`}>
                <Link href={unlinkedHref(workspaceBase, item)} style={{ color: MEGA_TOKENS.accent, textDecoration: "none" }}>
                  {item.targetTitle}
                </Link>
                <span style={{ color: MEGA_TOKENS.muted, marginLeft: MEGA_SPACING_TOKENS[6] }}>
                  {unlinkedTypeLabel(item.kind, labels)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
