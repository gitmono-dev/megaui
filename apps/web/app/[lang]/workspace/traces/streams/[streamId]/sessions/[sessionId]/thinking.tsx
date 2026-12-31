"use client";
import { useEffect, useRef, useState } from "react";
import {
  button,
  failure,
  readTrace,
  TraceError,
  useFailureMessage,
  useTraceLabels,
} from "@/lib/traces/client";
import type { TraceThinking } from "@/lib/traces/contract";

export function Thinking({
  path,
  id,
  onPermissionFailure,
}: {
  path: string;
  id: string;
  onPermissionFailure: (code: number) => void;
}) {
  const { labels } = useTraceLabels();
  const [items, setItems] = useState<TraceThinking["items"]>([]);
  const [blockCount, setBlockCount] = useState<number>();
  const [next, setNext] = useState<string | null>(null);
  const [lastPage, setLastPage] = useState<TraceThinking>();
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(0);
  const request = useRef<AbortController | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const seen = useRef(new Set<string>());
  const message = useFailureMessage(status);

  useEffect(() => {
    function clear() {
      request.current?.abort();
      request.current = null;
      if (details.current) details.current.open = false;
      seen.current.clear();
      setItems([]);
      setBlockCount(undefined);
      setNext(null);
      setLastPage(undefined);
      setLoaded(false);
      setBusy(false);
      setStatus(0);
    }
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      request.current?.abort();
    };
  }, []);

  async function read(previous?: TraceThinking) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setStatus(0);
    if (!previous) {
      seen.current.clear();
      setItems([]);
      setBlockCount(undefined);
      setNext(null);
      setLastPage(undefined);
    }
    try {
      const query = new URLSearchParams();
      if (previous?.next_cursor) query.set("cursor", previous.next_cursor);
      const page = await readTrace<TraceThinking>(path, signal, query);
      if (signal.aborted) return;
      const count = (previous ? items.length : 0) + page.items.length;
      if (
        page.checkpoint_id !== id ||
        !page.resource_id ||
        !/^[0-9a-f]{64}$/.test(page.content_digest) ||
        (previous &&
          (previous.resource_id !== page.resource_id ||
            previous.content_digest !== page.content_digest ||
            previous.block_count !== page.block_count ||
            !previous.next_cursor)) ||
        page.items.length > 200 ||
        count > page.block_count ||
        page.truncated !== (page.next_cursor !== null) ||
        (page.truncated && page.items.length === 0) ||
        page.truncated !== count < page.block_count ||
        (page.next_cursor !== null && seen.current.has(page.next_cursor))
      )
        throw new TraceError(409);
      if (page.next_cursor) seen.current.add(page.next_cursor);
      setItems(previous ? [...items, ...page.items] : page.items);
      setBlockCount(page.block_count);
      setNext(page.next_cursor);
      setLastPage(page);
      setLoaded(true);
    } catch (error) {
      if (!signal.aborted) {
        const code = failure(error);
        if (code === 401 || code === 404) {
          onPermissionFailure(code);
        } else {
          seen.current.clear();
          setItems([]);
          setBlockCount(undefined);
          setNext(null);
          setLastPage(undefined);
          setLoaded(false);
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
    <details
      ref={details}
      data-traces="thinking"
      className="rounded-md border p-3"
      onToggle={(event) => {
        if (event.currentTarget.open && !loaded && !busy) void read();
      }}
    >
      <summary className="cursor-pointer font-medium">
        {labels.thinking}
        {blockCount !== undefined ? ` (${blockCount})` : ""}
      </summary>
      <div className="mt-3 space-y-3">
        {status !== 0 && <p role="alert">{message}</p>}
        {busy && <p role="status">{labels.loading}</p>}
        {loaded && blockCount === 0 && <p>{labels.emptyThinking}</p>}
        {items.map((item, index) => (
          <section key={index} data-turn-key={item.turn_key ?? undefined}>
            <p className="font-mono text-xs text-neutral-500">
              {item.turn_key ?? "—"}
              {item.thinkingSignature ? ` · ${item.thinkingSignature}` : ""}
            </p>
            <pre
              className="max-h-[40vh] overflow-auto whitespace-pre-wrap rounded-md bg-neutral-500/10 p-3 text-xs"
              dir="auto"
            >
              {item.thinking}
            </pre>
          </section>
        ))}
        {status !== 0 && (
          <button className={button} disabled={busy} onClick={() => void read()}>
            {labels.retry}
          </button>
        )}
        {next && lastPage && blockCount !== undefined && (
          <button className={button} disabled={busy} onClick={() => void read(lastPage)}>
            {labels.moreThinking} ({items.length} / {blockCount})
          </button>
        )}
      </div>
    </details>
  );
}
