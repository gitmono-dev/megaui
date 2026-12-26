"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { Doc } from "@megaui/core";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { KbdChip } from "@megaui/ui/shell";
import { MEGA_TOKENS } from "@megaui/ui/tokens";
import { useTranslation } from "@/hooks/use-translation";
import { calendarDay } from "./doc-query";
import { docHref, localDateKey, matchBlocks, readOutline } from "./doc-discovery";
import { docWorkspaceLabels } from "@megaui/i18n";
import { useDesk, commands, type Action } from "./doc-desk";
import { QueryResults } from "./doc-views";
import styles from "./doc-tools.module.css";

type Choice = { title: string; id?: string; block?: string; path?: string };
function shortcut(e: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "code">) {
  if (!(e.metaKey || e.ctrlKey || e.altKey) || !/^(Key[A-Z]|Digit\d|F\d{1,2})$/.test(e.code))
    return "";
  return [
    e.metaKey && "⌘",
    e.ctrlKey && "Ctrl",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    e.code.replace(/^(Key|Digit)/, ""),
  ]
    .filter(Boolean)
    .join("+");
}
export function DocFinder({
  onSave,
  destination,
  currentTitle,
  currentId,
  onPanel,
  searchInput,
  search = "",
  roam = false,
  setRoam,
  short = false,
  setShort,
}: {
  onSave?: () => void;
  roam?: boolean;
  setRoam?: (value: boolean) => void;
  short?: boolean;
  setShort?: (value: boolean) => void;
  currentId?: string;
  currentTitle?: string;
  destination?: (href: string, id: string) => string;
  onPanel?: (id: string, block?: string) => void;
  searchInput?: React.RefObject<HTMLInputElement | null>;
  search?: string;
}) {
  const { locale, t } = useTranslation();
  const labels = t.workspace.docs;
  const base = "/" + locale + "/workspace";
  const router = useRouter();
  const l = docWorkspaceLabels[locale];
  const desk = useDesk();
  const palette = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<Action>();
  const [invalid, setInvalid] = useState(false);
  const graph = base + "/docs/graph" + (currentId ? "?doc=" + encodeURIComponent(currentId) : "");
  const run: Record<Action, (() => void) | undefined> = {
    find: () => show(search),
    today: () => choose({ title: localDateKey(new Date()) }),
    graph: () => router.push(graph),
    desk: () => router.push(base + "/docs/desk"),
    commands: () => palette.current?.showModal(),
    pin: currentId ? () => desk.pin(currentId) : undefined,
    save: onSave,
  };
  function bind(action: Action, combo?: string) {
    const bindings = { ...desk.bindings };
    if (combo) bindings[action] = combo;
    else delete bindings[action];
    setEditing(undefined);
    setInvalid(false);
    desk.mutation.mutate({ key: "keys", value: { kind: "keys", bindings } });
  }
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const docs = useQuery({
    queryKey: megaQueryKeys.docs(),
    queryFn: () => megaGet<Doc[]>("docs"),
    enabled: open || !!searchInput,
    retry: false,
  });
  const choices = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!open || !docs.isSuccess || q.startsWith("?")) return [];
    const rows: Choice[] = docs.data
      .filter((d) => d.title.toLowerCase().includes(q))
      .map((d) => ({ title: d.title, id: d.id }));
    rows.sort(
      (a, b) =>
        Number(b.title === query.trim()) - Number(a.title === query.trim()) ||
        Number(b.title.toLowerCase() === q) - Number(a.title.toLowerCase() === q),
    );
    if (q) {
      const blocks = matchBlocks(readOutline(docs.data).hits, q);
      const daily=calendarDay(query.trim(),new Date());
      if(daily && daily!==query.trim() && !rows.some(row=>row.title===daily)){
        const existing=docs.data.find(d=>d.title===daily);
        rows.unshift({title:daily,id:existing?.id});
      }
      const create = { title: query.trim() };
      if (!/^#\d+$/.test(q) && !rows.some((row) => row.title.toLowerCase() === q))
        rows.splice(Math.min(rows.length, 4), 0, create);
      rows.push(
        ...blocks.map((hit) => ({
          title: hit.text,
          path: [hit.doc.title, ...hit.path].join(" › "),
          id: hit.doc.id,
          block: hit.id,
        })),
      );
    }
    return rows;
  }, [open, docs.data, docs.isSuccess, query]);
  function show(value: string) {
    setOpen(true);
    setQuery(value);
    setIndex(0);
    dialog.current?.showModal();
  }
  const busy = useRef(false);
  const action = useMutation({
    mutationFn: async ({ choice }: { choice: Choice; side: boolean }) =>
      choice.id ??
      (await megaPost<{ targetId: string }>(["docs", "resolve-or-create"], { title: choice.title }))
        .targetId,
    onSuccess(id, { choice, side }) {
      dialog.current?.close();
      if (!choice.id) {
        void client.invalidateQueries({ queryKey: megaQueryKeys.docs() });
        void client.invalidateQueries({ queryKey: megaQueryKeys.titleIndex() });
      }
      if (side && onPanel && (id !== currentId || choice.block)) onPanel(id, choice.block);
      else if (side && !currentId && docs.data?.some((d) => d.id !== id)) {
        const anchor = docs.data.find((d) => d.id !== id)!;
        router.push(
          docHref(base, anchor.id) +
            "?" +
            new URLSearchParams({ panel: JSON.stringify([id, choice.block]) }),
        );
      } else {
        const href = docHref(base, id, choice.block);
        router.push(destination?.(href, id) ?? href);
      }
    },
    onSettled() {
      busy.current = false;
    },
  });
  function choose(choice: Choice | undefined, side = false) {
    if (busy.current) return;
    const text = dialog.current?.open ? query.trim() : (choice?.title ?? "");
    if (/^#\d+$/.test(text)) {
      dialog.current?.close();
      router.push(base + "/issues/" + text.slice(1));
      return;
    }
    if (!choice) return;
    busy.current = true;
    action.mutate({ choice, side });
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.defaultPrevented ||
        document.querySelector('dialog[open],[role="dialog"]')
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest('input,textarea,select,[data-mega-docs="comments"]')
      )
        return;
      const bound = commands.find((name) => desk.bindings[name] === shortcut(event));
      if (bound && run[bound]) {
        event.preventDefault();
        event.stopPropagation();
        run[bound]();
        return;
      }
      if (roam && event.ctrlKey && !event.metaKey) {
        const key = event.key.toLowerCase();
        if (event.shiftKey && !event.altKey && key === "d") {
          event.preventDefault();
          choose({ title: localDateKey(new Date()) });
          return;
        }
        if (
          event.altKey &&
          !event.shiftKey &&
          ["p", "n"].includes(key) &&
          currentTitle &&
          /^\d{4}-\d\d-\d\d$/.test(currentTitle)
        ) {
          const day = new Date(currentTitle + "T12:00:00");
          if (!Number.isFinite(day.getTime())) return;
          day.setDate(day.getDate() + (key === "n" ? 1 : -1));
          event.preventDefault();
          choose({ title: localDateKey(day) });
          return;
        }
      }
      if (
        event.altKey ||
        event.shiftKey ||
        (!event.metaKey && !event.ctrlKey) ||
        (event.key.toLowerCase() !== "u" && !(roam && event.key.toLowerCase() === "p"))
      )
        return;
      if (
        !roam &&
        event.target instanceof Element &&
        event.target.closest("[contenteditable=true]")
      )
        return;
      event.preventDefault();
      show(search);
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  useEffect(() => {
    const input = searchInput?.current;
    function onEnter(event: KeyboardEvent) {
      if (event.key !== "Enter" || event.isComposing || !input?.value.trim() || docs.isError)
        return;
      event.preventDefault();
      const title = input.value.trim();
      const exact =
        docs.data?.find((d) => d.title === title) ??
        docs.data?.find((d) => d.title.toLowerCase() === title.toLowerCase());
      choose({ title, id: exact?.id }, event.shiftKey);
    }
    input?.addEventListener("keydown", onEnter);
    return () => input?.removeEventListener("keydown", onEnter);
  });
  const active = Math.min(index, Math.max(0, choices.length - 1));
  useEffect(() => {
    dialog.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div className={styles.bar} data-mega-docs="finder">
      <button type="button" aria-keyshortcuts="Meta+U Control+U" onClick={() => show(search)}>
        <span>{labels.findPage}</span>
        <KbdChip>⌘U</KbdChip>
      </button>
      <button
        type="button"
        disabled={action.isPending}
        onClick={() => choose({ title: localDateKey(new Date()) })}
      >
        {labels.today}
      </button>
      <Link
        href={base + "/docs/graph" + (currentId ? "?doc=" + encodeURIComponent(currentId) : "")}
      >
        {currentId ? labels.nearby : labels.sidebar.graph}
      </Link>
      {desk.user && (
        <>
          <Link href={base + "/docs/desk"}>{l.desk}</Link>
          {currentId && (
            <button type="button" disabled={desk.mutation.isPending} onClick={run.pin}>
              {desk.entries.some(
                ({ value }) => value.kind === "pin" && value.doc === currentId && !value.block,
              )
                ? l.pinned
                : l.pin}
            </button>
          )}
          <button type="button" onClick={run.commands}>
            {l.commands}
          </button>
          {desk.mutation.isError && <span role="alert">{l.failed}</span>}
          <dialog
            className={styles.popup}
            aria-label={l.commands}
            ref={palette}
            onClose={() => {
              setEditing(undefined);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (!editing || e.key === "Escape" || e.nativeEvent.isComposing) return;
              if (["Meta", "Alt", "Control", "Shift"].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const combo = shortcut(e);
              if (
                !combo ||
                commands.some((k) => k !== editing && desk.bindings[k] === combo) ||
                /^(Ctrl|⌘)\+(C|V|A|X|Z|S|R|T|N|W|L|P|U)$/.test(combo)
              ) {
                setInvalid(true);
                return;
              }
              bind(editing, combo);
            }}
          >
            <strong>{l.commands}</strong>
            <p>{l.shortcutHint}</p>
            {commands.map((name) => (
              <div key={name} className={styles.bar}>
                <button
                  type="button"
                  style={{ flex: 1, textAlign: "left" }}
                  disabled={!run[name] || name === "commands"}
                  onClick={() => {
                    palette.current?.close();
                    run[name]?.();
                  }}
                >
                  {l[name]}
                </button>
                <button
                  type="button"
                  disabled={desk.mutation.isPending}
                  aria-label={l.keys + " · " + l[name]}
                  onClick={() => {
                    setEditing(name);
                    setInvalid(false);
                  }}
                >
                  <kbd>{editing === name ? l.press : desk.bindings[name] || l.keys}</kbd>
                </button>
                <button
                  type="button"
                  disabled={!desk.bindings[name] || desk.mutation.isPending}
                  onClick={() => bind(name)}
                >
                  {l.reset}
                </button>
              </div>
            ))}
            {invalid && <p role="alert">{l.duplicate}</p>}
            {desk.mutation.isError && <p role="alert">{l.failed}</p>}
            <button type="button" onClick={() => palette.current?.close()}>
              {l.close}
            </button>
          </dialog>
        </>
      )}
      {!open && action.isError && <span role="alert">{labels.error}</span>}
      <dialog
        className={styles.popup}
        ref={dialog}
        aria-label={labels.findPage}
        onClose={() => {
          setOpen(false);
          action.reset();
        }}
        style={{ color: MEGA_TOKENS.text, background: MEGA_TOKENS.bg }}
      >
        <input
          autoFocus
          aria-label={labels.findPage}
          value={query}
          placeholder={labels.findPage}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              choose(choices[active], e.shiftKey);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIndex(
                (active + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
                  Math.max(1, choices.length),
              );
            }
          }}
        />
        <small>{labels.searchHelp}</small>
        <button type="button" onClick={() => setQuery("? ")}>
          {labels.filterBlocks}
        </button>
        {/^#\d+$/.test(query.trim()) && (
          <Link href={base + "/issues/" + query.trim().slice(1)}>
            {labels.issueNumber} {query.trim()}
          </Link>
        )}
        {query.startsWith("?") && <QueryResults input={query.slice(1).trim()} />}
        {setRoam && setShort && (
          <div className={styles.bar}>
            <button type="button" aria-pressed={roam} onClick={() => setRoam(!roam)}>
              {labels.roamKeys}
            </button>
            <button type="button" aria-pressed={short} onClick={() => setShort(!short)}>
              {labels.namespace}
            </button>
            <button
              type="button"
              onClick={() => {
                dialog.current?.close();
                window.print();
              }}
            >
              {labels.print}
            </button>
          </div>
        )}
        {open && (action.isError || docs.isError) && <p role="alert">{labels.error}</p>}
        {docs.isPending && labels.loading}
        <div role="listbox" aria-label={labels.results}>
          {choices.map((row, i) => (
            <button
              key={JSON.stringify([row.id, row.block, i])}
              role="option"
              aria-selected={active === i}
              type="button"
              onClick={(event) => choose(row, event.shiftKey)}
            >
              {row.path && <small>{row.path}</small>}
              {row.id ? row.title : labels.newPage.replace("{title}", row.title)}
            </button>
          ))}
        </div>
      </dialog>
    </div>
  );
}
