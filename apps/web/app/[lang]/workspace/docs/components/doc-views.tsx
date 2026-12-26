"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { Doc } from "@megaui/core";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_TOKENS } from "@megaui/ui/tokens";
import { useTranslation } from "@/hooks/use-translation";
import { Figure, Kanban, Whiteboard } from "./doc-figures";
import { Mermaid } from "./doc-diagram";
import type { BlockTools } from "@megaui/ui/content/editor";
import { formula } from "./doc-math";
import { countWords, docHref, readOutline, type OutlineHit } from "./doc-discovery";
import { calculate, localMedia, queryHits } from "./doc-query";
import { HitLinks } from "./doc-library-list";
import styles from "./doc-tools.module.css";
import { useDesk } from "./doc-desk";
import { extensions, type Extension } from "./doc-extensions";

function Timer({ minutes }: { minutes?: number }) {
  const labels = useTranslation().t.workspace.docs;
  const [total, setTotal] = useState(0);
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (started === null) return;
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, [started]);
  const elapsed = Math.floor((total + (started === null ? 0 : now - started)) / 1000);
  const seconds = minutes ? Math.max(0, Math.round(minutes * 60) - elapsed) : elapsed;
  useEffect(() => {
    if (minutes && seconds === 0) {
      setTotal(minutes * 60000);
      setStarted(null);
    }
  }, [minutes, seconds]);
  return (
    <div className={styles.bar}>
      <output>
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </output>
      <button
        type="button"
        disabled={!!minutes && seconds === 0}
        onClick={() => {
          const time = Date.now();
          setNow(time);
          if (started !== null) setTotal(total + time - started);
          setStarted(started === null ? time : null);
        }}
      >
        {started === null ? labels.startTimer : labels.stopTimer}
      </button>
      <button
        type="button"
        onClick={() => {
          setTotal(0);
          setStarted(null);
        }}
      >
        {labels.resetTimer}
      </button>
    </div>
  );
}

function Media({ kind, url }: { kind: string; url: string }) {
  const [visible, setVisible] = useState(false);
  const [resource, setResource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const labels = useTranslation().t.workspace.docs;
  const source = typeof location === "undefined" ? null : localMedia(url, location.origin);
  useEffect(() => {
    if (!visible || !source) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setFailed(false);
    const load = async () => {
      const response = await fetch(source, {
        mode: "same-origin",
        credentials: "same-origin",
        redirect: "error",
        signal: controller.signal,
      });
      const mime = response.headers.get("content-type")?.split(";")[0]?.toLowerCase();
      if (
        !response.ok ||
        !(kind === "pdf" ? mime === "application/pdf" : mime?.startsWith("video/"))
      )
        throw new Error();
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setResource(objectUrl);
    };
    void load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [kind, visible, source]);
  if (!source) return <small>{labels.blockedMedia}</small>;
  return (
    <div className={styles.bar}>
      <button
        type="button"
        onClick={() => {
          setResource(null);
          setVisible(!visible);
        }}
      >
        {visible ? labels.hideMedia : labels.showMedia}
      </button>
      {visible &&
        (failed ? (
          <small role="alert">{labels.error}</small>
        ) : !resource ? (
          labels.loading
        ) : kind === "pdf" ? (
          <>
            <iframe title={kind} sandbox="" src={resource} width="100%" height={360} />
            <a href={resource} target="_blank" rel="noopener noreferrer">
              PDF ↗
            </a>
          </>
        ) : (
          <video controls preload="metadata" style={{ maxWidth: "100%" }} src={resource} />
        ))}
    </div>
  );
}

export function QueryResults({ input, current }: { input: string; current?: Doc }) {
  const labels = useTranslation().t.workspace.docs;
  const docs = useQuery({
    queryKey: megaQueryKeys.docs(),
    queryFn: () => megaGet<Doc[]>("docs"),
    retry: false,
  });
  const results = useMemo(() => {
    if (!Array.isArray(docs.data)) return null;
    const rows = docs.data.map((d) => (current?.id === d.id ? current : d));
    return queryHits(
      input,
      readOutline(rows).hits,
      new Map(rows.map((d) => [d.id, d.title])),
      current?.title,
    );
  }, [docs.data, current, input]);
  return docs.isPending ? (
    labels.loading
  ) : docs.isError ? (
    labels.error
  ) : results ? (
    <HitLinks hits={results} />
  ) : (
    <small role="alert">{labels.invalidExpression}</small>
  );
}

const macro =
  /^\{\{\s*(calc|query|timer|pomo|word-count|character-count|callout|steps|timeline|whiteboard|excalidraw|kanban|diagram|mermaid|pdf|video)\s*(?::\s*([\s\S]*?))?\}\}$/i;
function component(hit: OutlineHit) {
  const math = /\$\$([^$]+)\$\$/.exec(hit.text);
  if (math) return { kind: "formula", value: math[1]! };
  const match = macro.exec(hit.text.replace(/^\{\{\[\[query\]\]/i, "{{query"));
  if (match) return { kind: match[1]!.toLowerCase(), value: match[2] ?? "" };
  const property = /^([^:\n]{1,64})::\s*(.*)$/.exec(hit.text);
  return property ? { kind: "property", value: property[1]!, content: property[2] } : null;
}

function Diagram({ source }: { source: string }) {
  const edges = source
    .split(/[;\n]/)
    .map((line) => line.trim().split(/\s*(?:-->|->|→)\s*/))
    .filter((row) => row.length > 1)
    .slice(0, 40);
  return (
    <figure style={{ margin: 0, overflowX: "auto" }}>
      {edges.map((row, i) => (
        <div className={styles.bar} key={i}>
          {row.map((label, j) => (
            <span key={j}>
              {j > 0 ? " ⟶ " : ""}
              <span
                style={{
                  display: "inline-block",
                  padding: "6px 9px",
                  border: "1px solid " + MEGA_TOKENS.border,
                  borderRadius: 6,
                }}
              >
                {label}
              </span>
            </span>
          ))}
        </div>
      ))}
    </figure>
  );
}

export function DocViews({
  toolsRef,
  doc,
  article,
  titles,
}: {
  doc: Doc;
  toolsRef?: RefObject<BlockTools | null>;
  titles?: ReadonlyMap<string, string>;
  article: RefObject<HTMLDivElement | null>;
}) {
  const { t, locale } = useTranslation();
  const labels = t.workspace.docs;
  const { hits } = useMemo(() => readOutline([doc], titles), [doc, titles]);
  const { entries } = useDesk();
  const widgets = useMemo(
    () =>
      hits.flatMap((hit) => {
        const view = component(hit);
        if (!view) return [];
        const name = (Object.keys(extensions) as Extension[]).find(key => extensions[key].includes(view.kind));
        if (name && entries.some(e=>e.value.kind==="disabled" && e.value.name===name)) return [];
        return [{hit,...view}];
      }),
    [entries,hits],
  );
  const base = "/" + locale + "/workspace";
  useEffect(() => {
    if (!widgets.length || !article.current) return;
    const root = article.current;
    const labels = new Map(
      widgets.map((widget) => [
        widget.hit.id,
        widget.kind === "calc"
          ? "= " + (calculate(widget.value) ?? "…")
          : widget.kind === "property"
            ? widget.value
            : "",
      ]),
    );
    function update() {
      root.querySelectorAll<HTMLElement>("[data-mega-block][data-block-id]").forEach((node) => {
        const text = labels.get(node.dataset.blockId!);
        const span = node.querySelector<HTMLElement>(
          ":scope > span[data-lexical-text]:last-of-type",
        );
        if (!span) return;
        if (text && !node.closest('[data-mega-content="embed-live"]')) span.dataset.docView = text;
        else delete span.dataset.docView;
      });
    }
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { subtree: true, childList: true });
    return () => {
      observer.disconnect();
      root
        .querySelectorAll<HTMLElement>("[data-doc-view]")
        .forEach((node) => delete node.dataset.docView);
    };
  }, [article, widgets]);
  if (!widgets.length) return null;
  const properties=widgets.filter(row=>row.kind==="property");
  return (
    <section
      aria-label={labels.views}
      data-mega-docs="views"
      style={{ padding: "4px 32px", fontSize: "var(--mega-density-font-size)" }}
    >
      {properties.length>1 && (
        <table className={styles.list}>
          <tbody>{properties.map(row=>(
            <tr key={row.hit.id}>
              <th><Link href={docHref(base,doc.id,row.hit.id)}>{row.value}</Link></th>
              <td>{"content" in row?row.content:null}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {widgets.filter(row=>row.kind!=="property"||properties.length===1).map(({ kind, hit, value, ...view }) => {
        const children = hits.filter((row) => row.parents.at(-1) === hit.id);
        const contents = kind.endsWith("-count")
          ? hits
              .filter((row) => row.parents.includes(hit.id))
              .map((row) => row.text)
              .join(" ")
          : "";
        return (
          <div
            key={hit.id}
            data-doc-widget={kind}
            style={{
              marginBlock: 10,
              padding: "8px 12px",
              borderInlineStart: "3px solid " + MEGA_TOKENS.accent,
              background: MEGA_TOKENS.subtle,
            }}
          >
            <Link
              href={docHref(base, doc.id, hit.id)}
              style={{ color: MEGA_TOKENS.muted, fontSize: 12 }}
            >
              {labels.source} ↗
            </Link>{" "}
            {kind === "property" && (
              <>
                <strong>{value}</strong> {"content" in view ? view.content : null}
              </>
            )}
            {kind === "calc" && (
              <output>
                {value} = {calculate(value) ?? labels.invalidExpression}
              </output>
            )}
            {kind === "timer" && <Timer />}
            {kind === "formula" && (formula(value) ?? <code>{value}</code>)}
            {kind === "pomo" &&
              (Number(value) > 0 && Number(value) <= 1440 ? (
                <Timer key={value} minutes={Number(value)} />
              ) : (
                labels.invalidExpression
              ))}
            {kind === "word-count" && (
              <output>
                {labels.wordCount} · {countWords(contents)}
              </output>
            )}
            {kind === "character-count" && (
              <output>
                {labels.characterCount} · {Array.from(contents).length}
              </output>
            )}
            {kind === "query" && <QueryResults current={doc} input={value} />}
            {["steps", "timeline", "callout"].includes(kind) && (
              <Figure hit={hit} kind={kind} value={value} rows={children} hits={hits} />
            )}
            {kind === "mermaid" && (
              <Mermaid
                source={[value, ...children.map((c) => c.text)].filter(Boolean).join("\n")}
              />
            )}
            {kind === "diagram" && (
              <Diagram source={value || children.map((c) => c.text).join("\n")} />
            )}
            {(kind === "whiteboard" || kind === "excalidraw") && (
              <Whiteboard hit={hit} editable={!!toolsRef} />
            )}
            {(kind === "video" || kind === "pdf") && <Media key={value} url={value} kind={kind} />}
            {kind === "kanban" && <Kanban tools={toolsRef} hit={hit} rows={children} hits={hits} />}
          </div>
        );
      })}
    </section>
  );
}
