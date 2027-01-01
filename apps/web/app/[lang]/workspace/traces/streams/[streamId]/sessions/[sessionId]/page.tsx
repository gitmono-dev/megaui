"use client";

import { useParams } from "next/navigation";
import { TraceSessionBoundary } from "@/lib/traces/client";
import { Session } from "./session";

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

