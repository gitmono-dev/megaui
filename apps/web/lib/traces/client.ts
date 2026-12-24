"use client";

import { createElement, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";

export const button =
  "rounded-md border px-3 py-2 text-sm font-medium hover:bg-neutral-500/10 disabled:opacity-50";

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
  if (!id || !data?.user.id || isPending) return null;
  return createElement(
    "div",
    {
      className: "h-full min-w-0",
      hidden: isRefetching,
      key: JSON.stringify([data.user.id, id]),
    },
    children,
  );
}
