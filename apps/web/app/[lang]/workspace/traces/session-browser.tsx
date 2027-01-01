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
  useTracePage,
  useFailureMessage,
} from "@/lib/traces/client";
import type { TraceSession, TracePage } from "@/lib/traces/contract";

import { Session } from "./streams/[streamId]/sessions/[sessionId]/session";
import styles from "./traces.module.css";

export function SessionBrowser({ stream, direct = false }: { stream: string; direct?: boolean }) {
  const { labels, root } = useTraceLabels();
  const [filters, setFilters] = useState("");
  const [current, setCurrent] = useState("");
  function choose(id: string) {
    setCurrent(id);
    const path = root + "/streams/" + encodeURIComponent(stream);
    window.history.replaceState(null, "", id ? path + "/sessions/" + encodeURIComponent(id) : direct ? path : root);
  }
  return (
    <div className={styles.split} data-selected={!!current}>
      <section className={styles.sidebar} data-traces="sessions">
        <header><Link href={root}>{labels.title}</Link> / {labels.sessions}
          <code title={stream}>{stream.slice(0, 8)}</code>
        </header>
        <details open={direct || undefined}>
          <summary>{labels.filters}{filters ? " •" : ""}</summary>
      <form
        className={styles.filters} onReset={() => { setFilters(""); choose(""); }}
        onSubmit={(e) => {
          e.preventDefault();
          const query = new URLSearchParams();
          new FormData(e.currentTarget).forEach((value, key) => {
            if (value) query.set(key, String(value));
          });
          choose("");
          setFilters(query.toString());
        }}
      >
        {(["agent", "session", "code_commit", "since", "until"] as const).map((key) => (
          <label key={key} className="grid gap-1 text-xs">
            {labels[key]}
            <input
              className={input}
              name={key}
              placeholder={key === "since" || key === "until" ? "2026-12-22T00:00:00Z" : undefined}
            />
          </label>
        ))}
        <button className={button + " self-end"}>{labels.filter}</button>
        <button type="reset">{labels.resetFilters}</button>
      </form>

        </details>
        <Directory key={filters} stream={stream} filters={filters} current={current} onSelect={choose} />
      </section>
      {current ? <Session key={current} stream={stream} session={current} onBack={() => choose("")} />
        : <p className={styles.empty}>{labels.choose}</p>}
    </div>
  );
}

function Directory({ stream, filters, current, onSelect }: {
  stream: string; filters: string; current: string; onSelect: (id: string) => void;
}) {
  const { labels, root } = useTraceLabels();
  const load = useCallback(
    async (signal: AbortSignal, cursor: string | null) => {
      await requireVersion(signal);
      const query = new URLSearchParams(filters);
      if (cursor) query.set("cursor", cursor);
      return readTrace<TracePage<TraceSession>>(
        "streams/" + segment(stream) + "/sessions",
        signal,
        query,
      );
    },
    [stream, filters],
  );
  const { page, status, cursor, go } = useTracePage(load);
  const message = useFailureMessage(status ?? 0);
  return (
    <div className={styles.directory}>
      {status ? (
        <div role="alert">
          {message}{" "}
          <button className={button} onClick={() => go(status === 503 ? cursor : null)}>
            {labels.retry}
          </button>
        </div>
      ) : !page ? (
        <p role="status">{labels.loading}</p>
      ) : (
        <>
          {!page.items.length && <p>{labels.none}</p>}
          {page.items.map((item) => (
            <Link
              key={item.session_id}
              aria-current={current === item.session_id ? "true" : undefined}
              onClick={event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onSelect(item.session_id);
              }}
              href={
                root +
                "/streams/" +
                encodeURIComponent(stream) +
                "/sessions/" +
                encodeURIComponent(item.session_id)
              }
              prefetch={false}
            >
              <strong title={item.session_key}>{item.session_key}</strong>
              <small>{item.capture_time?.replace("T", " ").replace("+00:00", "Z")} · {item.checkpoint_count} {labels.checkpoints}</small>
              {item.code_link && <code title={item.code_link}>{item.code_link.slice(0, 8)}</code>}
            </Link>
          ))}
          {cursor && (
            <button className={button} onClick={() => { onSelect(""); go(null); }}>
              {labels.first}
            </button>
          )}
          {page.next_cursor && (
            <button className={button} onClick={() => { onSelect(""); go(page.next_cursor); }}>
              {labels.next}
            </button>
          )}
        </>
      )}
    </div>
  );
}
