"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  button,
  input,
  readTrace,
  requireVersion,
  segment,
  useTraceLabels,
  TraceSessionBoundary,
  useTracePage,
  useFailureMessage,
} from "@/lib/traces/client";
import type { TraceTarget, TraceStream, TracePage } from "@/lib/traces/contract";

import { SessionBrowser } from "./session-browser";
import styles from "./traces.module.css";

export default function Traces() {
  return (
    <TraceSessionBoundary>
      <Projects />
    </TraceSessionBoundary>
  );
}
function Projects() {
  const { labels, root } = useTraceLabels();
  const [path, setPath] = useState("");
  const [project, setProject] = useState("");
  return (
    <div className={styles.workbench} data-traces="streams"><section className={styles.toolbar}>
      <h1>{labels.title}</h1>
      <form
        className={styles.project}
        onSubmit={(e) => {
          e.preventDefault();
          setProject(path.trim());
        }}
      >
        <input
          className={input + " flex-1"}
          placeholder="/project"
          aria-label={labels.project}
          value={path}
          onChange={(e) => {
            window.history.replaceState(null, "", root);
            setPath(e.target.value);
            setProject("");
          }}
          required
        />
        <button className={button}>{labels.browse}</button>
      </form>
    </section>
      {project && <Streams key={project} path={project} />}
    </div>
  );
}
function Streams({ path }: { path: string }) {
  const [choice, setChoice] = useState("");
  const { labels, root } = useTraceLabels();
  const load = useCallback(
    async (signal: AbortSignal, cursor: string | null) => {
      await requireVersion(signal);
      const target = await readTrace<TraceTarget>(
        "targets/resolve",
        signal,
        new URLSearchParams({ path }),
      );
      return readTrace<TracePage<TraceStream>>(
        "targets/" + segment(target.target_id) + "/streams",
        signal,
        new URLSearchParams(cursor ? { cursor } : {}),
      );
    },
    [path],
  );
  const { page, status, cursor, go } = useTracePage(load);
  const message = useFailureMessage(status ?? 0);
  const selected = page?.items.find(item => item.stream_id === choice)
    ?? (!cursor && !page?.next_cursor && page?.items.length === 1 ? page.items[0] : undefined);
  return (
    <>
      <section className={styles.streams} data-traces="stream-options">
        {status ? <div role="alert">{message} <button onClick={() => go(status === 503 ? cursor : null)}>{labels.retry}</button></div>
          : !page ? <p role="status">{labels.loading}</p>
          : <>
            {!page.items.length && <p>{labels.none}</p>}
            {page.items.map(item => (
              <Link key={item.stream_id} href={root + "/streams/" + encodeURIComponent(item.stream_id)}
                prefetch={false} aria-current={item === selected ? "true" : undefined}
                onClick={event => {
                  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  if (selected === item) return;
                  window.history.replaceState(null, "", root);
                  setChoice(item.stream_id);
                }}>
                {labels.stream} <code title={item.stream_id}>{item.stream_id}</code>
                <span>{item.accepted_tip !== item.indexed_tip || item.status === "index_pending" ? labels.pending : item.status}</span>
              </Link>
            ))}
            {cursor && <button onClick={() => { window.history.replaceState(null, "", root); go(null); }}>{labels.first}</button>}
            {page.next_cursor && <button onClick={() => { window.history.replaceState(null, "", root); go(page.next_cursor); }}>{labels.next}</button>}
            {selected && <details><summary>{labels.metadata}</summary>
              <div>{selected.source} · {selected.owner} · {selected.epoch}</div>
              <div>{labels.accepted} {selected.accepted_tip ?? "—"}</div>
              <div>{labels.indexed} {selected.indexed_tip ?? "—"}</div>
            </details>}
          </>}
      </section>
      {selected && <SessionBrowser key={selected.stream_id} stream={selected.stream_id} />}
    </>
  );
}
