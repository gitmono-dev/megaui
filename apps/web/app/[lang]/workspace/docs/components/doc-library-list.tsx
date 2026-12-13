"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Doc } from "@megaui/core";
import { useTranslation } from "@/hooks/use-translation";
import { DocTransfer, downloadPages } from "./doc-transfer";
import { docHref, matchBlocks, readOutline, type OutlineHit } from "./doc-discovery";
import styles from "./doc-tools.module.css";

export function HitLinks({ hits }: { hits: OutlineHit[] }) {
  const { t, locale } = useTranslation();
  const [limit, setLimit] = useState(30);
  const labels = t.workspace.docs;
  return (
    <div className={styles.list} data-mega-docs="block-hits">
      <strong>
        {labels.results} · {hits.length}
      </strong>
      {hits.slice(0, limit).map((hit) => (
        <p key={JSON.stringify([hit.doc.id, hit.id])}>
          <Link href={docHref("/" + locale + "/workspace", hit.doc.id, hit.id)}>
            <small>{[hit.doc.title, ...hit.path].join(" › ")}</small>
            {hit.task === undefined ? "" : hit.task ? "☑ " : "☐ "}
            {hit.text || "…"}
          </Link>
        </p>
      ))}
      {limit < hits.length && (
        <button onClick={() => setLimit(limit + 30)} type="button">
          {labels.moreResults}
        </button>
      )}
    </div>
  );
}

type SortKey = "title" | "createdAt" | "updatedAt" | "mentions" | "words";
export function DocLibraryList({
  docs,
  rows,
  scoped,
  search,
  view,
}: {
  docs: Doc[];
  rows: Doc[];
  scoped: Doc[];
  search: string;
  view: string | null;
}) {
  const { t, locale } = useTranslation();
  const labels = t.workspace.docs;
  const base = "/" + locale + "/workspace";
  const { mentions, words, hits } = useMemo(() => readOutline(docs), [docs]);
  const [sort, setSort] = useState<{ key: SortKey; dir: number }>();
  const [selection, setSelection] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const selected = selection.filter((id) => rows.some((row) => row.id === id));
  const ids = new Set(scoped.map((doc) => doc.id));
  const matches = (search.trim() ? matchBlocks(hits, search) : hits).filter((hit) =>
    ids.has(hit.doc.id),
  );
  const columns: Record<SortKey, string> = {
    title: labels.pageName,
    words: labels.words,
    mentions: labels.mentions,
    createdAt: labels.created,
    updatedAt: labels.updated,
  };
  const ordered = sort
    ? [...rows].sort((a, b) => {
        const { key, dir } = sort;
        if (key === "mentions" || key === "words") {
          const values = key === "mentions" ? mentions : words;
          return ((values.get(a.id) ?? 0) - (values.get(b.id) ?? 0)) * dir;
        }
        return a[key].localeCompare(b[key]) * dir;
      })
    : rows;
  if (view === "tasks")
    return (
      <>
        <label className={styles.bar}>
          <input
            type="checkbox"
            checked={done}
            onChange={(event) => setDone(event.target.checked)}
          />
          {labels.includeDone}
        </label>
        <HitLinks
          hits={matches.filter((hit) => hit.task === false || (done && hit.task === true))}
        />
      </>
    );
  const params = new URLSearchParams();
  for (const id of selected.slice(1)) params.append("panel", JSON.stringify([id]));
  return (
    <>
      {view === "list" && (
        <>
          <DocTransfer />
          {selected.length > 0 && (
            <div className={styles.bar}>
              <Link href={docHref(base, selected[0]!) + (params.size ? "?" + params : "")}>
                {labels.openSet} ({selected.length})
              </Link>
              <button
                type="button"
                onClick={() => downloadPages(rows.filter((doc) => selected.includes(doc.id)))}
              >
                {labels.exportPages}
              </button>
            </div>
          )}
          <table className={styles.list} data-mega-docs="list">
            <thead>
              <tr>
                {(Object.keys(columns) as SortKey[]).map((key) => (
                  <th
                    key={key}
                    aria-sort={
                      sort?.key === key ? (sort.dir > 0 ? "ascending" : "descending") : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setSort({ key, dir: sort?.key === key ? -sort.dir : 1 })}
                    >
                      {columns[key]}
                      {sort?.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordered.map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={doc.title}
                      checked={selected.includes(doc.id)}
                      onChange={(event) =>
                        setSelection(
                          event.target.checked
                            ? [...selected, doc.id]
                            : selected.filter((id) => id !== doc.id),
                        )
                      }
                    />{" "}
                    <Link href={docHref(base, doc.id)}>{doc.title}</Link>
                  </td>
                  <td>{words.get(doc.id)}</td>
                  <td>{mentions.get(doc.id) ?? 0}</td>
                  <td>{new Date(doc.createdAt).toLocaleDateString(locale)}</td>
                  <td>{new Date(doc.updatedAt).toLocaleDateString(locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {search.trim() && <HitLinks hits={matches} />}
    </>
  );
}
