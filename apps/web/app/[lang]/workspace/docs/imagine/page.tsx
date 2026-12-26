"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Doc } from "@megaui/core";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { docHref, readOutline } from "../components/doc-discovery";
import styles from "../components/doc-utilities.module.css";

const Board = dynamic(() => import("../components/doc-board"), { ssr: false });
export default function ImaginePage() {
  return (
    <Suspense>
      <Imagine />
    </Suspense>
  );
}

function Imagine() {
  const { t, locale } = useTranslation();
  const l = t.workspace.docs;
  const base = "/" + locale + "/workspace";
  const params = useSearchParams();
  const [id, setId] = useState(params?.get("doc") ?? "");
  const [block, setBlock] = useState(params?.get("block") ?? "");
  const [open, setOpen] = useState(false);
  const docs = useQuery({ queryKey: megaQueryKeys.docs(), queryFn: () => megaGet<Doc[]>("docs") });
  const page = docs.data?.find((doc) => doc.id === id);
  const hits = useMemo(
    () => (page ? readOutline([page], new Map(docs.data?.map((d) => [d.id, d.title]))).hits : []),
    [page, docs.data],
  );
  const root = block ? hits.find((h) => h.id === block) : hits[0];
  const branches = hits.filter((h) => (!block || h.parents.includes(block)) && h.text);
  const nodes = root
    ? [
        { id: "root", text: block ? root.text || page!.title : page!.title, parent: "" },
        ...branches.map((h) => ({
          id: h.id,
          text: h.text,
          parent:
            h.parents
              .slice()
              .reverse()
              .find((key) => branches.some((n) => n.id === key)) ?? "root",
        })),
      ]
    : [];
  return (
    <main className={styles.page}>
      <Link href={base + "/docs"}>← {l.sidebar.allDocs}</Link>
      <h1>{l.sidebar.imagine}</h1>
      <div className={styles.actions}>
        <select
          aria-label={l.selectDoc}
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setBlock("");
          }}
        >
          <option value="">{l.selectDoc}</option>
          {docs.data?.map((d) => (
            <option value={d.id} key={d.id}>
              {d.title}
            </option>
          ))}
        </select>
        <select
          disabled={!page}
          aria-label={l.selectBlock}
          value={block}
          onChange={(e) => setBlock(e.target.value)}
        >
          <option value="">{l.entire}</option>
          {hits.map((hit) => (
            <option key={hit.id} value={hit.id}>
              {[...hit.path, hit.text || hit.id].join(" › ")}
            </option>
          ))}
        </select>
        <button disabled={!root || nodes.length > 300} onClick={() => setOpen(true)}>
          {l.board}
        </button>
      </div>
      {docs.isError && <p role="alert">{l.error}</p>}
      {page && (
        <article>
          <h2>
            {l.mindMap} · <Link href={docHref(base, id, block)}>{page.title}</Link>
          </h2>
          <p>{l.mapHint}</p>
          {nodes.slice(0, 301).map((n) => (
            <div
              key={n.id}
              style={{
                marginLeft: n.parent
                  ? 20 *
                    (1 +
                      (branches.find((h) => h.id === n.id)?.parents.length ?? 0) -
                      (block ? 1 + (root?.parents.length ?? 0) : 0))
                  : 0,
                padding: 5,
                overflowWrap: "anywhere",
              }}
            >
              {n.parent ? "• " : ""}
              {n.text}
            </div>
          ))}
          {nodes.length > 300 && <p role="alert">{l.mapLimit}</p>}
        </article>
      )}
      {open && page && root && (
        <Board
          doc={page.id}
          block={block || "document"}
          editable={page.canEdit === true}
          close={() => setOpen(false)}
          branches={nodes}
        />
      )}
    </main>
  );
}
