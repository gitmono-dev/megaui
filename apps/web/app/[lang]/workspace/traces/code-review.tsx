"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { megaGet } from "@megaui/ui/query";
import type { getCommitDetail } from "@/lib/adapter/code-overview";
import { useTraceLabels, useTracePage } from "@/lib/traces/client";
import styles from "./traces.module.css";

type Commit = Awaited<ReturnType<typeof getCommitDetail>>;

export function CodeReview({ sha }: { sha?: string | null }) {
  const { labels, root } = useTraceLabels();
  const [open, setOpen] = useState(false);
  if (!sha || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha) || /^0+$/.test(sha)) {
    return <small>{labels.noCode}</small>;
  }
  const base = root.slice(0, -"/traces".length);
  return (
    <section className={styles.review}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "▾" : "▸"} {labels.review}</button>{" "}
      <Link prefetch={false} href={base + "/commits/" + sha} title={sha}>{sha.slice(0, 8)} ↗</Link>
      {open && <Files key={sha} base={base} sha={sha.toLowerCase()} />}
    </section>
  );
}

function Files({ sha, base }: { sha: string; base: string }) {
  const [number, setNumber] = useState(1);
  return <DiffPage key={number} number={number} sha={sha} base={base} change={setNumber} />;
}

function DiffPage({ number, sha, base, change }: {
  number: number; sha: string; base: string; change: (page: number) => void;
}) {
  const { labels } = useTraceLabels();
  const load = useCallback(async () => {
    const commit = await megaGet<Commit>(["code-history", sha], { page: String(number) });
    if (commit.sha !== sha) throw new Error("Commit mismatch");
    return { schema_version: 1, items: [commit], next_cursor: null };
  }, [sha, number]);
  const { page, status, go } = useTracePage(load);
  const commit = page?.items[0];
  if (status) return <div role="alert">{labels.unavailable} <button onClick={() => go(null)}>{labels.retry}</button></div>;
  if (!commit) return <p role="status">{labels.loading}</p>;
  return (
    <div>
      <p>{commit.message} · {labels.changed} {commit.total}{" "}
        {commit.changeList && <Link prefetch={false} href={base + "/cls/" + encodeURIComponent(commit.changeList.publicId)}>
          CL !{commit.changeList.number} ↗
        </Link>}
      </p>
      {commit.files.map(file => (
        <details key={file.path}>
          <summary>{file.path}</summary>
          <pre dir="ltr">{file.data || "—"}</pre>
        </details>
      ))}
      {number > 1 && <button onClick={() => change(number - 1)}>{labels.previous}</button>}
      {number * commit.limit < commit.total && <button onClick={() => change(number + 1)}>{labels.next}</button>}
    </div>
  );
}
