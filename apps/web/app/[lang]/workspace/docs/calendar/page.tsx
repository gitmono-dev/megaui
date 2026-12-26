"use client";

import { Suspense, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Circle, Plus } from "lucide-react";
import { outlineTemplates, type Doc } from "@megaui/core";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { WorkspaceLoading } from "../../components/workspace-loading";
import {
  announceDocChange,
  docHref,
  localDateKey,
  type OutlineHit,
} from "../components/doc-discovery";
import { PagePanel, useDocUpdates, type Panel } from "../components/doc-panels";
import { useDesk } from "../components/doc-desk";
import { dailyIndex, isDay, monthGrid, shiftDay, shiftMonth } from "./days";
import styles from "./calendar.module.css";

export default function CalendarPage() {
  return (
    <Suspense>
      <Calendar />
    </Suspense>
  );
}

function Calendar() {
  const { t, locale } = useTranslation();
  const docs = t.workspace.docs;
  const l = docs.calendar;
  const base = "/" + locale + "/workspace";
  const desk = useDesk();
  const client = useQueryClient();
  const params = useSearchParams();
  const requested = params?.get("date") ?? "";
  const today = localDateKey(new Date());
  const selected = isDay(requested) ? requested : today;
  const [browse, setBrowse] = useState<string>();
  const month = browse ?? selected.slice(0, 7);
  const feed = useRef<HTMLElement>(null);
  useDocUpdates();
  const list = useQuery({
    queryKey: megaQueryKeys.docs(),
    queryFn: () => megaGet<Doc[]>("docs"),
    refetchOnMount: "always",
    retry: false,
  });
  const index = useMemo(() => dailyIndex(list.data ?? []), [list.data]);
  const templates = useMemo(() => outlineTemplates(list.data ?? []), [list.data]);
  const preference = desk.entries.find((entry) => entry.key === "daily-template")?.value;
  const templateIndex =
    preference?.kind === "daily-template"
      ? templates.findIndex(
          (item) => item.source === preference.doc && item.block === preference.block,
        )
      : null;
  const create = useMutation({
    mutationFn: (title: string) => megaPost(["docs", "resolve-or-create"], { title }),
    onSuccess: async () => {
      announceDocChange();
      void client.invalidateQueries({ queryKey: megaQueryKeys.titleIndex() });
      await client.invalidateQueries({ queryKey: megaQueryKeys.docs() });
    },
  });
  const busy = create.isPending || desk.mutation.isPending;
  function open(day: string) {
    if (busy || !isDay(day)) return;
    create.reset();
    if (day !== selected || !requested)
      window.history.pushState(null, "", base + "/docs/calendar?date=" + day);
    setBrowse(undefined);
    feed.current?.scrollTo({ top: 0 });
    if (!index.pages.has(day)) create.mutate(day);
  }

  if (list.isPending) return <WorkspaceLoading variant="page" label={docs.loading} />;
  if (list.isError)
    return (
      <main role="alert">
        {docs.error} <button onClick={() => void list.refetch()}>{docs.graph.retry}</button>
      </main>
    );

  const weekdays = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const days = monthGrid(month);
  const monthTasks = index.days
    .filter((day) => day.startsWith(month))
    .reverse()
    .flatMap((day) => index.tasks.get(day) ?? []);
  const older = index.days.filter((day) => day < selected);
  const current = index.pages.get(selected);
  return (
    <main data-mega-docs="calendar" className={styles.container}>
      <div className={styles.layout}>
        <aside className={styles.rail} aria-label={docs.sidebar.calendar}>
          <Link className={styles.back} href={base + "/docs"}>
            <ArrowLeft size={15} />
            {docs.sidebar.allDocs}
          </Link>
          <div className={styles.row}>
            <h2 aria-live="polite">
              {new Date(month + "-01").toLocaleDateString(locale, {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
            </h2>
            <button
              data-mega-control=""
              disabled={month === "1000-01"}
              aria-label={l.prevMonth}
              onClick={() => setBrowse(shiftMonth(month, -1))}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              data-mega-control=""
              disabled={month === "9999-12"}
              aria-label={l.nextMonth}
              onClick={() => setBrowse(shiftMonth(month, 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className={styles.grid}>
            {days.slice(0, 7).map((day) => (
              <span key={day}>{weekdays.format(new Date(day))}</span>
            ))}
            {days.map((day) => {
              const note = index.pages.has(day);
              const count = index.tasks.get(day)?.length ?? 0;
              const label = [day, note && l.note, count && l.tasks + " " + count]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  key={day}
                  data-mega-control=""
                  data-day={day}
                  title={label}
                  aria-label={label}
                  data-outside={!day.startsWith(month)}
                  aria-current={day === today ? "date" : undefined}
                  aria-pressed={day === selected}
                  disabled={busy || !isDay(day)}
                  onClick={() => open(day)}
                >
                  {new Date(day).getUTCDate()}
                  <span className={styles.dots}>
                    {note && <i />}
                    {count > 0 && <i className={styles.pending} />}
                  </span>
                </button>
              );
            })}
          </div>
          <div className={styles.legend}>
            <i />
            {l.note}
            <i className={styles.pending} />
            {l.tasks}
          </div>
          <form
            className={styles.jump}
            onSubmit={(e) => {
              e.preventDefault();
              open(String(new FormData(e.currentTarget).get("date")));
            }}
          >
            <input
              key={selected}
              defaultValue={selected}
              name="date"
              type="date"
              min="1000-01-01"
              max="9999-12-31"
              aria-label={l.jump}
              required
            />
            <button data-mega-control="" disabled={busy}>
              {l.go}
            </button>
          </form>
          <label className={styles.setting}>
            {l.template}
            <select
              disabled={busy || !desk.query.isSuccess}
              value={templateIndex ?? ""}
              onChange={(e) => {
                const template = e.target.value ? templates[Number(e.target.value)] : undefined;
                desk.mutation.mutate({
                  key: "daily-template",
                  value: template
                    ? { kind: "daily-template", doc: template.source, block: template.block }
                    : null,
                });
              }}
            >
              <option value="">{l.blank}</option>
              {templateIndex === -1 && (
                <option disabled value="-1">
                  {l.missing}
                </option>
              )}
              {templates.map((item, i) => (
                <option key={item.source + item.block} value={i}>
                  {item.name} · {item.title}
                </option>
              ))}
            </select>
          </label>
          {templateIndex === -1 && <p role="alert">{l.change}</p>}
          {(desk.query.isError || desk.mutation.isError) && <p role="alert">{docs.error}</p>}
          <section className={styles.tasks}>
            <h3>
              {l.monthly} <span>{monthTasks.length}</span>
            </h3>
            {monthTasks.length === 0 && <p>{l.empty}</p>}
            {monthTasks.map((hit) => (
              <Link href={docHref(base, hit.doc.id, hit.id)} key={hit.doc.id + hit.id}>
                <Circle size={12} />
                <span>{hit.text || docs.sidebar.tasks}</span>
                <time>{hit.doc.title.slice(5)}</time>
              </Link>
            ))}
          </section>
        </aside>
        <section className={styles.journal} ref={feed}>
          <div className={styles.head}>
            <h1>{l.title}</h1>
            <button
              data-mega-control=""
              disabled={busy || selected === "1000-01-01"}
              aria-label={l.prevDay}
              onClick={() => open(shiftDay(selected, -1))}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              data-mega-control=""
              className={styles.today}
              disabled={busy}
              onClick={() => open(today)}
            >
              {l.today}
            </button>
            <button
              data-mega-control=""
              disabled={busy || selected === "9999-12-31"}
              aria-label={l.nextDay}
              onClick={() => open(shiftDay(selected, 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {create.isError && <p role="alert">{l.failed}</p>}
          {!current && (
            <article className={styles.empty}>
              <h2>
                {selected} <small>{weekdays.format(new Date(selected))}</small>
              </h2>
              {create.isPending ? (
                <p role="status">{docs.loading}</p>
              ) : (
                <>
                  <p>{l.hint}</p>
                  <button data-mega-control="" disabled={busy} onClick={() => open(selected)}>
                    <Plus size={15} />
                    {l.create}
                  </button>
                </>
              )}
            </article>
          )}
          {[selected, ...older.slice(0, 3)].map((day) => {
            const doc = index.pages.get(day);
            return (
              doc && (
                <DayNote
                  key={doc.id}
                  doc={doc}
                  user={desk.user}
                  base={base}
                  references={index.references.get(doc.id) ?? []}
                />
              )
            );
          })}
          {older[3] && (
            <button
              data-mega-control=""
              disabled={busy}
              className={styles.earlier}
              onClick={() => open(older[3]!)}
            >
              {l.earlier} · {older[3]}
            </button>
          )}
        </section>
      </div>
    </main>
  );
}

function DayNote({
  doc,
  user,
  base,
  references,
}: {
  doc: Doc;
  user?: string;
  base: string;
  references: OutlineHit[];
}) {
  const { t, locale } = useTranslation();
  const l = t.workspace.docs.calendar;
  const [panel, setPanel] = useState<Panel>({ id: doc.id });
  return (
    <article className={styles.note} data-date={doc.title} data-mega-docs="detail">
      <PagePanel
        panel={panel}
        onUpdate={setPanel}
        user={user}
        dailyHeading={
          <h2>
            <Link href={docHref(base, doc.id)} title={l.open}>
              {doc.title} <ArrowUpRight size={15} />
            </Link>
            <small>
              {new Date(doc.title).toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" })}
            </small>
          </h2>
        }
      />
      {!panel.collapsed && references.length > 0 && (
        <details className={styles.links}>
          <summary>
            {l.links} · {references.length}
          </summary>
          {references.map((hit) => (
            <Link key={hit.doc.id + hit.id} href={docHref(base, hit.doc.id, hit.id)}>
              <strong>{hit.doc.title}</strong> {hit.text}
            </Link>
          ))}
        </details>
      )}
    </article>
  );
}
