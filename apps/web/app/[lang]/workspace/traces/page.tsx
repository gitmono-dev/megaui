"use client";

import Link from "next/link";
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
import type { TraceTarget, TraceStream, TracePage } from "@/lib/traces/contract";

export default function Traces() {
  return (
    <TraceSessionBoundary>
      <Projects />
    </TraceSessionBoundary>
  );
}
function Projects() {
  const { labels } = useTraceLabels();
  const [path, setPath] = useState("");
  const [project, setProject] = useState("");
  return (
    <section className={surface} data-traces="streams">
      <h1 className="mb-6 text-xl font-semibold">{labels.title}</h1>
      <form
        className="flex flex-wrap gap-2"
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
            setPath(e.target.value);
            setProject("");
          }}
          required
        />
        <button className={button}>{labels.browse}</button>
      </form>
      {project && <Streams key={project} path={project} />}
    </section>
  );
}
function Streams({ path }: { path: string }) {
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
              key={item.stream_id}
              className={row}
              href={root + "/streams/" + encodeURIComponent(item.stream_id)}
              prefetch={false}
            >
              <strong>
                {item.source} · {item.owner}
              </strong>{" "}
              <span className="text-xs">{item.stream_id}</span>
              <p>
                {item.accepted_tip !== item.indexed_tip || item.status === "index_pending"
                  ? labels.pending
                  : item.status}
              </p>
              <p className="font-mono text-xs">
                {labels.accepted} {item.accepted_tip ?? "—"}
              </p>
              <p className="font-mono text-xs">
                {labels.indexed} {item.indexed_tip ?? "—"}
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
