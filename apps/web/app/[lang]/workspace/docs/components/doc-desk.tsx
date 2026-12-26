"use client";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Doc } from "@megaui/core";
import { docWorkspaceLabels } from "@megaui/i18n";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { authClient } from "@/lib/auth-client";
import { useTranslation } from "@/hooks/use-translation";
import { docHref, readOutline } from "./doc-discovery";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Layers,
  Plus,
  Search,
  X,
  PanelsTopLeft,
} from "lucide-react";
import styles from "./desk.module.css";
import type { Extension } from "./doc-extensions";

export const commands = ["find", "today", "graph", "desk", "pin", "save", "commands"] as const;
export type Action = (typeof commands)[number];
export type Keys = Partial<Record<Action, string>>;
export type Item =
  | { kind: "pin"; doc: string; block?: string }
  | { kind: "set"; doc: string; panels: string[] }
  | { kind: "daily-template"; doc: string; block: string }
  | { kind: "review"; due: string; interval: number }
  | { kind: "disabled"; name: Extension }
  | { kind: "keys"; bindings: Keys };
type Entry = { key: string; value: Item };

export function useDesk() {
  const user = authClient.useSession().data?.user?.id;
  const client = useQueryClient();
  const key = ["doc-desk", user];
  const query = useQuery({
    queryKey: key,
    queryFn: () => megaGet<Entry[]>(["docs", "desk"]),
    enabled: !!user,
    staleTime: 15000,
  });
  const mutation = useMutation({
    mutationFn: async (entry: { key: string; value: Item | null }) =>
      megaPost(["docs", "desk"], entry),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const entries = Array.isArray(query.data) ? query.data : [];
  const bindings = entries.find((e) => e.value.kind === "keys")?.value;
  return {
    user,
    entries,
    enabled: (name: Extension) =>
      !entries.some((entry) => entry.value.kind === "disabled" && entry.value.name === name),
    query,
    mutation,
    bindings: bindings?.kind === "keys" ? bindings.bindings : ({} as Keys),
    pin(doc: string, block?: string) {
      mutation.mutate({ key: JSON.stringify([doc, block]), value: { kind: "pin", doc, block } });
    },
  };
}

export function Desk() {
  const { locale, t } = useTranslation();
  const l = docWorkspaceLabels[locale];
  const desk = useDesk();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const base = "/" + locale + "/workspace";
  const docs = useQuery({
    queryKey: megaQueryKeys.docs(),
    queryFn: () => megaGet<Doc[]>("docs"),
    enabled: !!desk.user,
  });
  const create = useMutation({
    mutationFn: async () => {
      const { targetId } = await megaPost<{ targetId: string }>(["docs", "resolve-or-create"], {
        title: title.trim(),
      });
      await megaPost(["docs", "desk"], {
        key: JSON.stringify([targetId, null]),
        value: { kind: "pin", doc: targetId },
      });
      return targetId;
    },
    onSuccess: (id) => {
      void desk.query.refetch();
      void docs.refetch();
      router.push(docHref(base, id));
    },
  });
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string>();
  const [adding, setAdding] = useState(false);
  const cards = useMemo(() => {
    const pages = new Map((docs.data ?? []).map((doc) => [doc.id, doc]));
    const outline = readOutline(docs.data ?? []).hits;
    return desk.entries.flatMap(({ key, value }) => {
      if (value.kind !== "pin" && value.kind !== "set") return [];
      const doc = pages.get(value.doc);
      const block = value.kind === "pin" ? value.block : undefined;
      const hit = block
        ? outline.find((row) => row.id === block && row.doc.id === value.doc)
        : undefined;
      const params = new URLSearchParams();
      if (value.kind === "set") value.panels.forEach((panel) => params.append("panel", panel));
      const preview = block
        ? hit
          ? [[...hit.path, hit.text || l.emptyBlock].join(" › ")]
          : []
        : outline
            .filter((row) => row.doc.id === value.doc && row.text)
            .slice(0, 8)
            .map((row) => row.text);
      const href =
        doc && (!block || hit)
          ? docHref(base, doc.id, block) + (params.size ? "?" + params : "")
          : undefined;
      const name = href && doc ? doc.title : l.unavailable;
      if (![name, ...preview].join(" ").toLowerCase().includes(filter.trim().toLowerCase()))
        return [];
      return [{ key, href, name, block, preview, set: value.kind === "set" ? value.panels.length : null }];
    });
  }, [base, docs.data, desk.entries, filter, l]);
  const index = cards.findIndex((card) => card.key === selected);
  const active = cards[index];
  const move = (offset: number) => setSelected(cards[index + offset]?.key);
  return (
    <main className={styles.desk} data-mega-docs="desk">
      <header className={styles.bar}>
        <Link href={base + "/docs"} aria-label={t.workspace.docs.sidebar.allDocs}>
          <ArrowLeft size={17} />
        </Link>
        <h1>{l.desk}</h1>
        <label>
          <Search size={15} />
          <input
            type="search"
            placeholder={l.searchDesk}
            aria-label={l.searchDesk}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setSelected(undefined);
            }}
          />
        </label>
        <button
          data-mega-control=""
          aria-label={l.overview}
          title={l.overview}
          aria-pressed={!active}
          onClick={() => setSelected(undefined)}
        >
          <LayoutGrid size={17} />
        </button>
        <button
          data-mega-control=""
          aria-label={l.stack}
          title={l.stack}
          aria-pressed={!!active}
          disabled={!cards.length}
          onClick={() => setSelected(cards[0]?.key)}
        >
          <Layers size={17} />
        </button>
        <button
          data-mega-control=""
          className={styles.add}
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus size={16} />
          {l.newNote}
        </button>
      </header>
      {adding && (
        <form
          className={styles.create}
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() && !create.isPending) create.mutate();
          }}
        >
          <input
            autoFocus
            aria-label={l.newNote}
            placeholder={t.workspace.docs.pageName}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button disabled={!title.trim() || create.isPending}>{l.newNote}</button>
        </form>
      )}
      {(desk.query.isError || docs.isError) && <p role="alert">{l.loadFailed}</p>}
      {(desk.mutation.isError || create.isError) && <p role="alert">{l.failed}</p>}
      {desk.query.isPending || docs.isPending ? (
        <p>{t.workspace.docs.loading}</p>
      ) : !cards.length ? (
        <p className={styles.empty}>{filter ? l.noMatches : l.empty}</p>
      ) : (
        <>
          {active && (
            <div className={styles.pager}>
              <button
                data-mega-control=""
                disabled={!index}
                aria-label={l.previous}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={18} />
              </button>
              {index + 1} / {cards.length}
              <button
                data-mega-control=""
                disabled={index === cards.length - 1}
                aria-label={l.next}
                onClick={() => move(1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
          <div className={active ? styles.stack : styles.grid}>
            {(active ? [active] : cards).map((card) => (
              <article key={card.key}>
                <button
                  data-mega-control=""
                  title={l.remove}
                  aria-label={l.remove + " · " + card.name}
                  disabled={desk.mutation.isPending}
                  onClick={() => desk.mutation.mutate({ key: card.key, value: null })}
                >
                  <X size={15} />
                </button>
                {card.href ? (
                  <Link href={card.href} aria-label={card.block ? undefined : card.name + (card.set !== null ? " · "+l.sets : "")}>
                    {card.set !== null && (
                      <small>
                        <PanelsTopLeft size={14} /> {l.sets} · {card.set}
                      </small>
                    )}
                    <strong>{card.name}</strong>
                    <ul>
                      {card.preview.slice(0, active ? 8 : 4).map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </Link>
                ) : (
                  <span>{card.name}</span>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
