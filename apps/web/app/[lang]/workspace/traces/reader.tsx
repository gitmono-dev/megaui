"use client";

import { useMemo, useState } from "react";
import { parseWindow, type Kind } from "@/lib/traces/events";
import { useTraceLabels } from "@/lib/traces/client";
import type { TraceTranscript } from "@/lib/traces/contract";
import styles from "./traces.module.css";

export function Reader({ pages }: { pages: TraceTranscript[] }) {
  const { labels } = useTraceLabels();
  const [raw, setRaw] = useState(false);
  const [filter, setFilter] = useState<Kind | "all">("all");
  const data = useMemo(() => parseWindow(pages.map(p => p.text).join(""),
    pages[0]?.byte_start ?? 0, !!pages.at(-1)?.truncated), [pages]);
  const showRaw = raw || !data.recognized;
  const visible = data.events.filter(e => filter === "all" || e.kind === filter);
  return (
    <>
      {data.recognized && <div className={styles.controls}>
        <button aria-pressed={!raw} onClick={() => setRaw(false)}>{labels.conversation}</button>
        <button aria-pressed={raw} onClick={() => setRaw(true)}>{labels.raw}</button>
        {!raw && <select aria-label={labels.filters} value={filter} onChange={e => setFilter(e.target.value as Kind | "all")}>
          {(["all", "user", "assistant", "thinking", "tool", "raw"] as const).map(kind =>
            <option key={kind} value={kind}>{labels[kind]}</option>)}
        </select>}
      </div>}
      <pre hidden={!showRaw} dir="auto" data-traces="raw">
        {pages.map(page => (
          <span key={page.byte_start} data-start={page.byte_start} data-end={page.byte_end}>{page.text}</span>
        ))}
      </pre>
      {!showRaw && <div className={styles.reader}>
        {data.partial && <p role="status">{labels.partialWindow}</p>}
        {!visible.length && <p>{labels.none}</p>}
        {visible.map((event, index) => {
          const header = <>
            <b>{labels[event.kind]}</b> {event.name}{" "}
            {event.kind === "tool" && event.result === undefined && <small>{labels.unpaired}</small>}
            {event.failed !== undefined && <strong data-failed={event.failed}>{event.failed ? labels.failed : labels.success}</strong>}
            {event.time && <time dateTime={event.time}>{event.time}</time>}
          </>;
          const key = [pages[0]?.byte_start, filter, index].join("-");
          if (event.kind === "user" || event.kind === "assistant") {
            return <section key={key}><header>{header}</header><div dir="auto">{event.text}</div></section>;
          }
          return <details key={key}>
            <summary>{header}</summary>
            {event.callId && <code>{event.callId}</code>}
            <div dir="auto">{event.text}</div>
            {event.result !== undefined && <><b>{labels.result}</b><div dir="auto">{event.result}</div></>}
          </details>;
        })}
      </div>}
    </>
  );
}
