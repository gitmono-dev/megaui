"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { isLegacySessionAlias } from "@/lib/traces/contract";
import { TraceSessionBoundary } from "@/lib/traces/client";
import { useTranslation } from "@/hooks/use-translation";

const segment = /^[a-zA-Z0-9_-]{1,256}$/;

function ResolveSession({ root, stream, alias }: { root: string; stream: string; alias: string }) {
  const [session, setSession] = useState<{ title: string; id: string }>();
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function resolve() {
      const response = await fetch(
        `/api/mega/sessions/${encodeURIComponent(alias)}?streamId=${stream}`,
        {
          cache: "no-store",
          redirect: "error",
          signal,
        },
      );
      if (!response.ok) throw new Error("Session unavailable");
      const { data } = await response.json();
      const id = data?.session_id;
      if (typeof id !== "string" || !segment.test(id)) throw new Error("Invalid session");
      if (typeof data.title !== "string") throw new Error("Invalid session");
      if (!signal.aborted) setSession({ title: data.title, id });
    }
    void resolve().catch(() => {
      if (!signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [alias, stream]);
  if (session)
    return (
      <main data-mega-session="summary">
        <h1>{session.title}</h1>
        <p>{session.id}</p>
      </main>
    );
  return failed ? <Unavailable root={root} /> : <p role="status">{t.workspace.traces.loading}</p>;
}

/** A session ID is meaningful only in its owning stream. */
export default function SessionPage() {
  // App Router preserves the encoded colon in historical checkpoint aliases.
  const threadId = useParams<{ threadId: string }>()?.threadId?.replace(
    /^(fallback|unsupported)%3[Aa]/,
    "$1:",
  );
  const streams = useSearchParams()?.getAll("streamId") ?? [];
  const { locale } = useTranslation();
  const root = `/${locale}/workspace/inbox`;
  const stream = streams[0];
  if (
    threadId &&
    stream &&
    streams.length === 1 &&
    segment.test(stream) &&
    isLegacySessionAlias(threadId)
  ) {
    return (
      <TraceSessionBoundary>
        <ResolveSession
          key={JSON.stringify([stream, threadId])}
          root={root}
          stream={stream}
          alias={threadId}
        />
      </TraceSessionBoundary>
    );
  }
  return <Unavailable root={root} />;
}

function Unavailable({ root }: { root: string }) {
  const { t } = useTranslation();
  return (
    <main className="p-6" data-mega-session="page">
      <div data-mega-session="not-found" role="alert">
        <h1>{t.workspace.session.notFound}</h1>
        <Link className="underline" href={root}>
          {t.workspace.nav.items.inbox}
        </Link>
      </div>
    </main>
  );
}
