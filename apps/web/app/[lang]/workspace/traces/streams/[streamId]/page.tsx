"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import {
  button,
  input,
  row,
  surface,
  readTrace,
  requireVersion,
  segment,
  useTraceLabels,
  TraceSessionBoundary,
  useTracePage,
  useFailureMessage,
} from "@/lib/traces/client";
import type { TraceSession, TracePage } from "@/lib/traces/contract";

export default function Sessions() {
  const streamId = useParams<{ streamId: string }>()?.streamId;
  return streamId ? (
    <TraceSessionBoundary>
      <Filters key={streamId} stream={streamId} />
    </TraceSessionBoundary>
  ) : null;
}

function Filters({ stream }: { stream: string }) {
  const { labels, root } = useTraceLabels();
  const [filters, setFilters] = useState("");
  return (
    <section className={surface} data-traces="sessions">
      <Link href={root} className="underline">
        {labels.title}
      </Link>
      <h1 className="my-4 text-lg font-semibold">
        {labels.sessions} · {stream}
      </h1>
      <form
        className="grid gap-2 md:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          const query = new URLSearchParams();
          new FormData(e.currentTarget).forEach((value, key) => {
            if (value) query.set(key, String(value));
          });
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
      </form>
      <Directory key={filters} stream={stream} filters={filters} />
    </section>
  );
}

function Directory({ stream, filters }: { stream: string; filters: string }) {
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
    <div className="mt-6 space-y-3">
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
              className={row}
              href={
                root +
                "/streams/" +
                encodeURIComponent(stream) +
                "/sessions/" +
                encodeURIComponent(item.session_id)
              }
              prefetch={false}
            >
              <strong>{item.session_key}</strong> · {item.checkpoint_count} {labels.checkpoints}
              <p className="text-xs">
                {item.capture_time} {item.code_link}
              </p>
            </Link>
          ))}
          {cursor && (
            <button className={button} onClick={() => go(null)}>
              {labels.first}
            </button>
          )}
          {page.next_cursor && (
            <button className={button} onClick={() => go(page.next_cursor)}>
              {labels.next}
            </button>
          )}
        </>
      )}
    </div>
  );
}
