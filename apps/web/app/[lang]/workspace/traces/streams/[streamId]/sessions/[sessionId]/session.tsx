"use client";
import Link from "next/link";
import { useState, useCallback } from "react";
import {
  button,
  readTrace,
  requireVersion,
  segment,
  useTraceLabels,
  useTracePage,
  useFailureMessage,
  TraceError,
} from "@/lib/traces/client";
import type { TraceCheckpoint, TraceSessionDetail, TracePage } from "@/lib/traces/contract";
import { Transcript } from "./transcript";

import styles from "../../../../traces.module.css";
import { CodeReview } from "../../../../code-review";

export function Session({ stream, session, onBack }: { stream: string; session: string; onBack?: () => void }) {
  const { root, labels } = useTraceLabels();
  const [selected, select] = useState("");
  const [detail, show] = useState<TraceSessionDetail>();
  const load = useCallback(
    async (signal: AbortSignal, cursor: string | null) => {
      await requireVersion(signal);
      const path = "streams/" + segment(stream) + "/sessions/" + segment(session);
      // The checkpoint cursor pins a watermark. Do not mix later summary counts into it.
      const info = cursor ? null : await readTrace<TraceSessionDetail>(path, signal);
      if (info && info.session_id !== session) throw new TraceError(409);
      const data = await readTrace<TracePage<TraceCheckpoint>>(
        path + "/checkpoints",
        signal,
        new URLSearchParams(cursor ? { cursor } : {}),
      );
      if (data.items.some((item) => item.session_id !== session)) throw new TraceError(409);
      if (info) {
        const latest = await readTrace<TraceSessionDetail>(path, signal);
        if (
          latest.session_id !== session ||
          latest.checkpoint_count !== info.checkpoint_count ||
          latest.indexed_watermark !== info.indexed_watermark
        )
          throw new TraceError(400);
        if (!signal.aborted) show(info);
      }
      return data;
    },
    [stream, session],
  );
  const { page, status, cursor, go } = useTracePage(load);
  const message = useFailureMessage(status ?? 0);
  const active = page?.items.find(item => item.checkpoint_id === selected)
    ?? (detail?.checkpoint_count === 1 ? page?.items[0] : undefined);
  const [copyStatus, setCopyStatus] = useState("");
  function change(next: string | null) {
    select("");
    go(next);
  }
  return (
    <section className={styles.detail} data-traces="checkpoints">
      <Link href={root + "/streams/" + encodeURIComponent(stream)} className="underline" onClick={event => {
        if (!onBack || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onBack();
      }}>
        {labels.sessions}
      </Link>
      {status ? (
        <div role="alert">
          {message}{" "}
          <button className={button} onClick={() => change(status === 503 ? cursor : null)}>
            {labels.retry}
          </button>
        </div>
      ) : !page || !detail ? (
        <p role="status">{labels.loading}</p>
      ) : (
        <>
          <header>
            <h1 title={detail.session_key}>{detail.session_key}</h1>
            <span>{detail.checkpoint_count} {labels.checkpoints} · {detail.completeness.status === "incomplete_session"
              ? labels.incompleteSession : detail.completeness.status === "partial" ? labels.partial : detail.completeness.status}</span>
            <a href={root + "/streams/" + encodeURIComponent(stream) + "/sessions/" + encodeURIComponent(session)}
              target="_blank" rel="noreferrer">{labels.session} ↗</a>
          </header>
          <details>
            <summary>{labels.metadata}</summary>
            <code>{detail.session_id}</code>{" "}
            <button onClick={async () => {
              try { await navigator.clipboard.writeText(detail.session_id); setCopyStatus(labels.copied); }
              catch { setCopyStatus(labels.copyFailed); }
            }}>{labels.copyId}</button> <span role="status">{copyStatus}</span>
            <div>{detail.capture_time} · {detail.code_link}</div>
            {active && <div>{active.checkpoint_id} · {labels.resourceCount} {active.resource_count}
              <div>{labels.tree} <code>{active.original_tree}</code></div></div>}
          </details>
          {!page.items.length && <p>{labels.none}</p>}
          <div className={styles.checkpoints} data-many={detail.checkpoint_count > 10}>
            {page.items.map(item => (
              <button key={item.checkpoint_id} type="button" title={item.checkpoint_key}
                aria-pressed={active === item} onClick={() => select(item.checkpoint_id)}>
                <strong>{item.checkpoint_key}</strong> · {item.completeness.status === "partial" ? labels.partial : item.completeness.status}
              </button>
            ))}
          </div>
          {cursor && (
            <button className={button} onClick={() => change(null)}>
              {labels.first}
            </button>
          )}
          {page.next_cursor && (
            <button className={button} onClick={() => change(page.next_cursor)}>
              {labels.next}
            </button>
          )}
          <CodeReview key={active?.checkpoint_id ?? session} sha={active?.code_link ?? detail.code_link} />
          {active && <Checkpoint key={active.checkpoint_id} stream={stream} session={session} id={active.checkpoint_id} />}
        </>
      )}
    </section>
  );
}

function Checkpoint({ stream, session, id }: { stream: string; session: string; id: string }) {
  const { labels } = useTraceLabels();
  const path = "streams/" + stream + "/sessions/" + session + "/checkpoints/" + id;
  const load = useCallback(
    async (signal: AbortSignal) => {
      segment(id);
      const item = await readTrace<TraceCheckpoint>(path, signal);
      if (item.session_id !== session || item.checkpoint_id !== id) throw new TraceError(409);
      return { schema_version: 1, items: [item], next_cursor: null };
    },
    [path, id, session],
  );
  const { page, status, go } = useTracePage(load);
  const message = useFailureMessage(status ?? 0);
  const item = page?.items[0];
  if (status)
    return (
      <div role="alert">
        {message}{" "}
        <button className={button} onClick={() => go(null)}>
          {labels.retry}
        </button>
      </div>
    );
  if (!item) return <p role="status">{labels.loading}</p>;
  if (
    !item.resource_count ||
    !item.completeness.redacted ||
    item.byte_start !== 0 ||
    item.byte_end === null
  )
    return <p>{labels.unreadable}</p>;
  return (
    <Transcript
      path={path + "/transcript"}
      thinkingPath={path + "/thinking"}
      id={id}
      total={item.byte_end}
    />
  );
}
