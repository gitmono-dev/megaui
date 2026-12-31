"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  button,
  readTrace,
  useTraceLabels,
  useFailureMessage,
  failure,
  TraceError,
} from "@/lib/traces/client";
import type { TraceTranscript } from "@/lib/traces/contract";
import { Thinking } from "./thinking";

type Resume = Pick<TraceTranscript, "next_cursor" | "byte_end" | "resource_id" | "content_digest">;

export function Transcript({
  path,
  thinkingPath,
  id,
  total,
}: {
  path: string;
  thinkingPath: string;
  id: string;
  total: number;
}) {
  const { labels } = useTraceLabels();
  const [pages, setPages] = useState<TraceTranscript[]>([]);
  const [resume, setResume] = useState<Resume>();
  const [status, setStatus] = useState(0);
  const [pageSize, setPageSize] = useState(16384);
  const [busy, setBusy] = useState(false);
  const [thinkingRevision, setThinkingRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const seen = useRef(new Set<string>());
  const message = useFailureMessage(status);
  const last = pages.at(-1);
  const clear = useCallback(() => {
    request.current?.abort();
    request.current = null;
    seen.current.clear();
    setPages([]);
    setBusy(false);
    setResume(undefined);
    setStatus(0);
    // Remounting clears loaded reasoning and aborts its in-flight request.
    setThinkingRevision((revision) => revision + 1);
  }, []);
  const permissionFailed = useCallback(
    (code: number) => {
      clear();
      setStatus(code);
    },
    [clear],
  );
  useEffect(() => {
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      request.current?.abort();
    };
  }, [clear]);
  async function read(previous?: Resume) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setStatus(0);
    setResume(undefined);
    if (!previous) {
      seen.current.clear();
      setPages([]);
    }
    try {
      const query = new URLSearchParams({ max_bytes: String(pageSize) });
      if (previous?.next_cursor) query.set("cursor", previous.next_cursor);
      const page = await readTrace<TraceTranscript>(path, signal, query);
      if (signal.aborted) return;
      const size = new TextEncoder().encode(page.text).length;
      if (
        page.checkpoint_id !== id ||
        !page.resource_id ||
        !/^[0-9a-f]{64}$/.test(page.content_digest) ||
        (previous &&
          (previous.resource_id !== page.resource_id ||
            previous.content_digest !== page.content_digest)) ||
        page.byte_start !== (previous?.byte_end ?? 0) ||
        page.byte_end - page.byte_start !== size ||
        size > pageSize ||
        (!size && total !== 0) ||
        page.byte_end > total ||
        page.truncated !== page.byte_end < total ||
        page.truncated !== (page.next_cursor !== null) ||
        (page.next_cursor !== null && (!page.next_cursor || seen.current.has(page.next_cursor)))
      )
        throw new TraceError(409);
      if (page.next_cursor) seen.current.add(page.next_cursor);
      setPages(previous ? [...pages.slice(-3), page] : [page]);
    } catch (error) {
      if (!signal.aborted) {
        const code = failure(error);
        if (code === 401 || code === 404) {
          permissionFailed(code);
        } else {
          setPages([]);
          // Never keep failed content. A transient outage can resume at the
          // verified byte boundary without retaining any prior page text.
          if (code === 503 && previous?.next_cursor) {
            const { next_cursor, byte_end, resource_id, content_digest } = previous;
            setResume({ next_cursor, byte_end, resource_id, content_digest });
          } else {
            seen.current.clear();
          }
          setStatus(code);
        }
      }
    } finally {
      if (!signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <article className="space-y-3 py-4">
      <Thinking
        key={thinkingRevision}
        path={thinkingPath}
        id={id}
        onPermissionFailure={permissionFailed}
      />
      {!last && total > 16384 && (
        <label className="mr-3 text-xs">
          {labels.pageSize}{" "}
          <select
            className={button}
            disabled={busy}
            value={pageSize}
            onChange={(event) => setPageSize(Number(event.target.value))}
          >
            <option value={16384}>16 KiB</option>
            <option value={131072}>128 KiB</option>
          </select>
        </label>
      )}
      {status !== 0 && <p role="alert">{message}</p>}
      {last && (
        <>
          <p className="font-mono text-xs">
            {pages[0]?.byte_start}–{last.byte_end} / {total} B
          </p>
          {total === 0 ? (
            <p>{labels.empty}</p>
          ) : (
            <pre
              className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md bg-neutral-500/10 p-3 text-xs"
              dir="auto"
            >
              {pages.map((page) => (
                <span key={page.byte_start} data-start={page.byte_start} data-end={page.byte_end}>
                  {page.text}
                </span>
              ))}
            </pre>
          )}
          {last.truncated && (
            <button className={button} disabled={busy} onClick={() => void read(last)}>
              {labels.more}
            </button>
          )}
        </>
      )}
      <button className={button} disabled={busy} onClick={() => void read(resume)}>
        {busy ? labels.loading : last ? labels.restart : status ? labels.retry : labels.open}
      </button>
      {resume && (
        <button className={button} disabled={busy} onClick={() => void read()}>
          {labels.restart}
        </button>
      )}
    </article>
  );
}
