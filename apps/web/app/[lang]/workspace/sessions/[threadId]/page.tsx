"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { isLegacySessionAlias } from "@/lib/traces/contract";
import { failure, TraceError, TraceSessionBoundary, useFailureMessage } from "@/lib/traces/client";
import { useTranslation } from "@/hooks/use-translation";

const segment = /^[a-zA-Z0-9_-]{1,256}$/;

function ResolveSession({ root, stream, alias }: { root: string; stream: string; alias: string }) {
  const router = useRouter();
  const { t } = useTranslation();
  const [status, setStatus] = useState<number>();
  const login = useFailureMessage(401);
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
      if (!response.ok) throw new TraceError(response.status);
      const { data } = await response.json();
      const id = data?.session_id;
      if (typeof id !== "string" || !segment.test(id)) throw new Error("Invalid session");
      if (!signal.aborted) router.replace(`${root}/streams/${stream}/sessions/${id}`);
    }
    void resolve().catch((error) => {
      if (!signal.aborted) setStatus(failure(error));
    });
    return () => controller.abort();
  }, [alias, root, router, stream]);
  if (status === 401)
    return (
      <p className="p-6" data-mega-session="login" role="alert">
        {login}
      </p>
    );
  return status ? <Unavailable root={root} /> : <p role="status">{t.workspace.traces.loading}</p>;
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
  const root = `/${locale}/workspace/traces`;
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
          {t.workspace.traces.title}
        </Link>
      </div>
    </main>
  );
}
