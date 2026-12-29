"use client";

import { useEffect, useRef, useState } from "react";

import shared from "../../cl-subpage.module.css";
import styles from "../checks.module.css";

export const MAX_LOG_LINES = 5000;

// Buck2 and rust tracing can emit terminal colors even for a non-TTY.
// Strip only SGR codes after assembling the stream, including split escapes.
const TERMINAL_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;:]*m`, "g");

export interface BuildLogViewerLabels {
  readonly title: string;
  readonly connecting: string;
  readonly streaming: string;
  readonly closed: string;
  readonly error: string;
  readonly empty: string;
  readonly truncated: string;
}

type StreamState = "connecting" | "streaming" | "closed" | "error";

const streamTones = {
  connecting: "warning",
  streaming: "accent",
  closed: "muted",
  error: "danger",
} as const;

interface ParsedSsePayload {
  readonly text: string;
  readonly sequence?: number;
}

interface LogBufferState {
  readonly completedLines: readonly string[];
  readonly partialLine: string;
  readonly truncated: boolean;
}

const EMPTY_LOG_BUFFER: LogBufferState = {
  completedLines: [],
  partialLine: "",
  truncated: false,
};

function parseSseChunkPayload(rawData: string, isLogChunkEvent: boolean): ParsedSsePayload {
  if (isLogChunkEvent && rawData.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(rawData);
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        if (record.type === "log.chunk" && typeof record.data === "string") {
          const sequence =
            typeof record.sequence === "number" &&
            Number.isSafeInteger(record.sequence) &&
            record.sequence > 0
              ? record.sequence
              : undefined;
          return { text: record.data, sequence };
        }
      }
    } catch {
      // Non-JSON payload; render verbatim.
    }
  }
  return { text: rawData };
}

function appendChunkToLogBuffer(prev: LogBufferState, rawText: string): LogBufferState {
  if (rawText.length === 0) return prev;
  const normalized = rawText.replace(/\r\n/g, "\n");
  const combined = prev.partialLine + normalized;
  const parts = combined.split("\n");
  const nextPartial = parts.pop() ?? "";
  let nextCompleted = parts.length > 0 ? prev.completedLines.concat(parts) : prev.completedLines;
  let truncated = prev.truncated;

  const maxCompleted = nextPartial.length > 0 ? MAX_LOG_LINES - 1 : MAX_LOG_LINES;
  if (nextCompleted.length > maxCompleted) {
    nextCompleted = nextCompleted.slice(nextCompleted.length - maxCompleted);
    truncated = true;
  }

  return {
    completedLines: nextCompleted,
    partialLine: nextPartial,
    truncated,
  };
}

/**
 * Live Buck2 build log viewer (`CLB-33`):
 * Connects via same-origin `EventSource('/api/mega/orion/attempts/<attemptId>/logs')`,
 * handles both Orion2 `log.chunk`/`log.complete` and default SSE events, preserves
 * cross-chunk partial lines until newline arrival, caps output at `MAX_LOG_LINES` (5000)
 * to prevent DOM OOM, and closes cleanly on unmount or attempt switch (`GC-09`).
 */
export function BuildLogViewer({
  attemptId,
  labels,
}: {
  readonly attemptId: string;
  readonly labels: BuildLogViewerLabels;
}) {
  const [buffer, setBuffer] = useState<LogBufferState>(EMPTY_LOG_BUFFER);
  const [streamState, setStreamState] = useState<StreamState>("connecting");
  const highestSequenceRef = useRef<number>(0);
  const output = useRef<HTMLPreElement>(null);
  const followOutput = useRef(true);

  useEffect(() => {
    const node = output.current;
    if (node && followOutput.current) node.scrollTop = node.scrollHeight;
  }, [buffer]);

  useEffect(() => {
    setBuffer(EMPTY_LOG_BUFFER);
    setStreamState("connecting");
    highestSequenceRef.current = 0;
    followOutput.current = true;

    if (typeof EventSource === "undefined" || !attemptId) {
      setStreamState("closed");
      return;
    }

    const url = `/api/mega/orion/attempts/${encodeURIComponent(attemptId)}/logs`;
    const eventSource = new EventSource(url);
    let closedByComplete = false;

    const appendEvent = (event: MessageEvent<unknown>) => {
      const isLogChunkEvent = event.type === "log.chunk";
      const parsed = parseSseChunkPayload(String(event.data ?? ""), isLogChunkEvent);
      // Deduplicate only structured Orion2 `log.chunk` events by strictly monotonic
      // `sequence`; default `message` events never interact with the sequence watermark.
      if (isLogChunkEvent && parsed.sequence !== undefined) {
        if (parsed.sequence <= highestSequenceRef.current) {
          return;
        }
        highestSequenceRef.current = parsed.sequence;
      }
      if (parsed.text.length === 0) return;
      setStreamState("streaming");
      setBuffer((prev) => appendChunkToLogBuffer(prev, parsed.text));
    };

    const handleComplete = () => {
      closedByComplete = true;
      setStreamState("closed");
      eventSource.close();
    };

    eventSource.onopen = () => {
      if (!closedByComplete) {
        setStreamState("streaming");
      }
    };
    eventSource.onmessage = appendEvent;
    eventSource.addEventListener("log.chunk", appendEvent as EventListener);
    eventSource.addEventListener("log.complete", handleComplete);
    eventSource.onerror = () => {
      if (closedByComplete) return;
      if (eventSource.readyState === EventSource.CLOSED) {
        setStreamState("closed");
      } else {
        setStreamState("error");
      }
    };

    return () => {
      eventSource.removeEventListener("log.chunk", appendEvent as EventListener);
      eventSource.removeEventListener("log.complete", handleComplete);
      eventSource.close();
    };
  }, [attemptId]);

  const visibleLines =
    buffer.partialLine.length > 0
      ? buffer.completedLines.concat(buffer.partialLine)
      : buffer.completedLines;

  return (
    <section
      data-attempt-id={attemptId}
      data-mega-cls="build-log-viewer"
      data-stream-state={streamState}
      className={shared.panel}
    >
      <div className={shared.panelHeader}>
        <h3 className={shared.panelTitle}>{labels.title}</h3>
        <span className={shared.pill} data-mega-cls="build-log-status" data-tone={streamTones[streamState]}>
          {labels[streamState]}
        </span>
      </div>
      {buffer.truncated ? (
        <p className={styles.truncated} data-mega-cls="build-log-truncated">
          {labels.truncated.replace("{limit}", String(MAX_LOG_LINES))}
        </p>
      ) : null}
      <pre
        ref={output}
        className={styles.output}
        data-mega-cls="build-log-output"
        onScroll={({ currentTarget }) => {
          // Leave the reader in place while they inspect an earlier line.
          followOutput.current =
            currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 8;
        }}
      >
        {visibleLines.length === 0 ? labels.empty : visibleLines.join("\n").replace(TERMINAL_COLOR, "")}
      </pre>
    </section>
  );
}
