"use client";

import { useParams } from "next/navigation";
import { TraceSessionBoundary } from "@/lib/traces/client";
import { SessionBrowser } from "../../session-browser";

export default function Sessions() {
  const stream = useParams<{ streamId: string }>()?.streamId;
  return stream ? <TraceSessionBoundary><SessionBrowser key={stream} stream={stream} direct /></TraceSessionBoundary> : null;
}
