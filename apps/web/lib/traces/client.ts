"use client";

import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import type { TraceCapabilities, TracePage } from "./contract";

export const surface = "h-full min-w-0 overflow-auto p-4 sm:p-8 text-sm [overflow-wrap:anywhere]";
export const button =
  "rounded-md border px-3 py-2 text-sm font-medium hover:bg-neutral-500/10 disabled:opacity-50";
export const row =
  "block w-full text-left border-b py-4 hover:bg-neutral-500/5 focus-visible:outline-offset-2";
export const input = "min-w-0 rounded-md border bg-transparent px-3 py-2";

export function useTraceLabels() {
  const { locale, t } = useTranslation();
  return {
    labels: t.workspace.traces,
    root: "/" + locale + "/workspace/traces",
  };
}

// Better Auth can retain stale data after a failed refresh. Hide the tree
// while revalidating, and unmount it on errors or a session change. A
// cross-tab logout must also clear the tree when offline refresh is skipped.
export function TraceSessionBoundary({ children }: { children: ReactNode }) {
  const { labels } = useTraceLabels();
  const { data, error, isPending, isRefetching, refetch } = authClient.useSession();
  const id = data?.session.id;
  const [signedOut, setSignedOut] = useState<string>();
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== "better-auth.message" || !event.newValue) return;
      try {
        const message = JSON.parse(event.newValue);
        if (message?.event === "session" && message.data?.trigger === "signout") setSignedOut(id);
      } catch {
        // An unreadable notification cannot confirm the previous session.
        setSignedOut(id);
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [id]);
  if (error || (id && signedOut === id))
    return createElement(
      "div",
      { role: "alert", "data-traces": "session-error" },
      labels.offline,
      " ",
      createElement("button", { className: button, onClick: () => void refetch() }, labels.retry),
    );
  if (isPending) return null;
  // A guest reads too; the key still unmounts the tree when a session starts or ends.
  const userId = data?.user.id;
  return createElement(
    "div",
    {
      className: "h-full min-w-0",
      hidden: isRefetching,
      key: id && userId ? JSON.stringify([userId, id]) : "anonymous",
    },
    children,
  );
}

export function segment(id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new TraceError(404);
  return id;
}
export class TraceError extends Error {
  constructor(readonly status: number) {
    super("Trace unavailable");
  }
}
export function failure(error: unknown) {
  return error instanceof TraceError ? error.status : 503;
}
export function useFailureMessage(status: number) {
  const { labels } = useTraceLabels();
  const { locale } = useTranslation();
  if (status === 401)
    return createElement(
      "a",
      { href: "/" + locale + "/signin", className: "underline" },
      labels.login,
    );
  return (
    {
      400: labels.reset,
      404: labels.denied,
      409: labels.invalid,
      413: labels.large,
    }[status] ?? labels.offline
  );
}

export async function readTrace<T>(
  path: string,
  signal: AbortSignal,
  query?: URLSearchParams,
): Promise<T> {
  const response = await fetch(
    "/api/mega/traces/" + path + (query?.size ? "?" + query.toString() : ""),
    {
      signal,
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    },
  );
  if (!response.ok) throw new TraceError(response.status);
  const { data } = (await response.json()) as { data: T };
  return data;
}

export async function requireVersion(signal: AbortSignal) {
  const caps = await readTrace<TraceCapabilities>("capabilities", signal);
  if (caps.snapshot_read_version !== 2) throw new TraceError(503);
}

// Mount the consumer with a key that includes account, route and committed filters.
export function useTracePage<T>(
  load: (signal: AbortSignal, cursor: string | null) => Promise<TracePage<T>>,
) {
  const [cursor, setCursor] = useState<string | null>(null);
  const visited = useRef(new Set<string>());
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ page?: TracePage<T>; status?: number }>({});
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void load(signal, cursor)
      .then((page) => {
        if (signal.aborted) return;
        if (page.next_cursor && visited.current.has(page.next_cursor)) throw new TraceError(400);
        setResult({ page });
      })
      .catch((error) => {
        if (!signal.aborted) setResult({ status: failure(error) });
      });
    return () => controller.abort();
  }, [load, cursor, attempt]);
  function go(next: string | null) {
    if (next === null) visited.current.clear();
    else visited.current.add(next);
    setResult({});
    setCursor(next);
    retry((n) => n + 1);
  }
  return { ...result, cursor, go };
}
