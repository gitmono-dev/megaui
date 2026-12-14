"use client";
import { useRef, useState, type RefObject } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { docWorkspaceLabels } from "@megaui/i18n";
import type { BlockTools } from "@megaui/ui/content/editor";
import { useTranslation } from "@/hooks/use-translation";
import { docHref, type OutlineHit } from "./doc-discovery";
import styles from "./doc-tools.module.css";

const Board = dynamic(() => import("./doc-board"), { ssr: false });
export function Whiteboard({ hit, editable }: { hit: OutlineHit; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const l = docWorkspaceLabels[useTranslation().locale];
  return (
    <div className={styles.bar}>
      <strong>{l.board}</strong>
      <button type="button" onClick={() => setOpen(true)}>
        {l.edit}
      </button>
      {open && (
        <Board block={hit.id} doc={hit.doc.id} editable={editable} close={() => setOpen(false)} />
      )}
    </div>
  );
}

type FigureProps = { hit: OutlineHit; rows: OutlineHit[]; hits: OutlineHit[] };
export function Kanban({
  hit,
  rows,
  hits,
  tools,
}: { tools?: RefObject<BlockTools | null> } & FigureProps) {
  const { locale } = useTranslation();
  const l = docWorkspaceLabels[locale];
  const drag = useRef<{ id: string; from: string } | null>(null);
  const [over, setOver] = useState("");
  const [error, setError] = useState(false);
  function move(id: string, from: string, to: string, before?: string) {
    setOver("");
    drag.current = null;
    if (id !== before) setError(!tools?.current?.move(hit.id, id, from, to, before));
  }
  function drop(to: string, before?: string) {
    if (!tools) return {};
    return {
      onDragOver: (e: React.DragEvent) => {
        if (drag.current) {
          e.preventDefault();
          e.stopPropagation();
          setOver(before ?? to);
        }
      },
      onDrop: (e: React.DragEvent) => {
        if (!drag.current) return;
        e.preventDefault();
        e.stopPropagation();
        move(drag.current.id, drag.current.from, to, before);
      },
    };
  }
  return (
    <>
      {error && <p role="alert">{l.changed}</p>}
      <div className={styles.columns}>
        {rows.map((column) => {
          const cards = hits.filter((row) => row.parents.at(-1) === column.id);
          return (
            <section
              key={column.id}
              {...drop(column.id)}
              data-column={column.id}
              data-over={over === column.id}
            >
              <h4>
                {column.text} <small>{cards.length}</small>
              </h4>
              {cards.map((card) => (
                <div
                  key={card.id}
                  draggable={!!tools}
                  data-card={card.id}
                  data-over={over === card.id}
                  onDragStart={(e) => {
                    drag.current = { id: card.id, from: column.id };
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", card.id);
                  }}
                  onDragEnd={() => {
                    drag.current = null;
                    setOver("");
                  }}
                  {...drop(column.id, card.id)}
                >
                  <Link
                    draggable={false}
                    href={docHref("/" + locale + "/workspace", hit.doc.id, card.id)}
                  >
                    {card.text || l.emptyBlock}
                  </Link>
                  {tools && (
                    <select
                      aria-label={l.move + " · " + card.text}
                      value={column.id}
                      onChange={(e) => move(card.id, column.id, e.target.value)}
                    >
                      {rows.map((row) => (
                        <option value={row.id} key={row.id}>
                          {row.text || l.emptyBlock}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

export function Figure({
  kind,
  rows,
  hits,
  value,
  hit,
}: FigureProps & { kind: string; value: string }) {
  const { locale } = useTranslation();
  const l = docWorkspaceLabels[locale];
  const tag = /^(tip|warning|note)\s*[:：]\s*/i.exec(value);
  const tone = tag?.[1]?.toLowerCase() as "tip" | "warning" | "note" | undefined;
  const list = (
    <ol>
      {rows.map((row, i) => {
        const date = kind === "timeline" ? /^(.{1,32}?)[:：]\s+(.+)$/u.exec(row.text) : null;
        const active = Number(value) === i + 1;
        return (
          <li key={row.id} aria-current={active ? "step" : undefined}>
            {date && <time>{date[1]}</time>}
            <Link href={docHref("/" + locale + "/workspace", hit.doc.id, row.id)}>
              {date?.[2] ?? row.text}
            </Link>
            {hits
              .filter((child) => child.parents.at(-1) === row.id)
              .map((child) => (
                <p key={child.id}>{child.text}</p>
              ))}
          </li>
        );
      })}
    </ol>
  );
  return (
    <div className={styles.figure} data-kind={kind} data-tone={tone ?? "note"}>
      {kind === "callout" ? (
        <details open>
          <summary>
            <b>{l[tone ?? "note"]}</b> {value.slice(tag?.[0].length ?? 0)}
          </summary>
          {list}
        </details>
      ) : (
        <>
          <b>{kind === "timeline" ? l.timeline : l.steps}</b>
          {list}
        </>
      )}
    </div>
  );
}
