"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, useCallback } from "react";
import {
  button,
  row,
  surface,
  readTrace,
  requireVersion,
  segment,
  useTraceLabels,
  TraceSessionBoundary,
  useTracePage,
  useFailureMessage,
  TraceError,
} from "@/lib/traces/client";
import type { TraceCheckpoint, TraceSessionDetail, TracePage } from "@/lib/traces/contract";
import { Transcript } from "./transcript";

export default function Checkpoints() {
  const params = useParams<{ streamId: string; sessionId: string }>();
  if (!params) return null;
  const { streamId, sessionId } = params;
  return (
    <TraceSessionBoundary>
      <Session key={JSON.stringify([streamId, sessionId])} stream={streamId} session={sessionId} />
    </TraceSessionBoundary>
  );
}

function Session({ stream, session }: { stream: string; session: string }) {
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
  function change(next: string | null) {
    select("");
    go(next);
  }
  return (
    <section className={surface} data-traces="checkpoints">
      <Link href={root + "/streams/" + encodeURIComponent(stream)} className="underline">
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
          <h1 className="mt-4 text-xl font-semibold">{detail.session_key}</h1>
          <p className="mb-4 text-xs">
            {detail.session_id} · {detail.checkpoint_count} {labels.checkpoints} ·{" "}
            {detail.completeness.status === "incomplete_session"
              ? labels.incompleteSession
              : detail.completeness.status === "partial"
                ? labels.partial
                : detail.completeness.status}
          </p>
          {!page.items.length && <p>{labels.none}</p>}
          {page.items.map((item) => (
            <div key={item.checkpoint_id}>
              <button
                type="button"
                className={row}
                aria-expanded={selected === item.checkpoint_id}
                onClick={() => select(selected === item.checkpoint_id ? "" : item.checkpoint_id)}
              >
                <strong>{item.checkpoint_key}</strong> ·{" "}
                {item.completeness.status === "partial" ? labels.partial : item.completeness.status}
                <span className="block font-mono text-xs">{item.code_link}</span>
              </button>
              {selected === item.checkpoint_id && (
                <Checkpoint stream={stream} session={session} id={selected} />
              )}
            </div>
          ))}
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
