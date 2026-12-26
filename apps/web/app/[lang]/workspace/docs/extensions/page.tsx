"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";
import type { Doc } from "@megaui/core";
import { useTranslation } from "@/hooks/use-translation";
import { extensions, type Extension, schedule } from "../components/doc-extensions";
import { useDesk } from "../components/doc-desk";
import { readOutline, docHref } from "../components/doc-discovery";
import styles from "../components/doc-utilities.module.css";

export default function Extensions() {
  const { locale, t } = useTranslation();
  const l = t.workspace.docs;
  const desk = useDesk();
  const base = "/" + locale + "/workspace";
  const [shown, setShown] = useState("");
  const [toggle, setToggle] = useState<{ name: Extension; checked: boolean } | null>(null);
  const enabled = desk.enabled("reviewCards");
  const docs = useQuery({
    queryKey: megaQueryKeys.docs(),
    queryFn: () => megaGet<Doc[]>("docs"),
    enabled,
  });
  const { hits } = readOutline(docs.data ?? []);
  const cards = hits.filter((hit) => /(?:^|\s)#card(?:\s|$)/i.test(hit.text));
  const reviews = new Map(desk.entries.map((e) => [e.key, e.value]));
  const keyFor = (id: string, block: string) => "review:" + id + ":" + block;
  const card = cards.find((hit) => {
    const item = reviews.get(keyFor(hit.doc.id, hit.id));
    return item?.kind !== "review" || Date.parse(item.due) <= Date.now();
  });
  const key = card ? keyFor(card.doc.id, card.id) : "";
  function rate(known: boolean) {
    const last = reviews.get(key);
    const timing = schedule(last?.kind === "review" ? last.interval : 0, known);
    desk.mutation.mutate({ key, value: { kind: "review", ...timing } });
    setShown("");
  }
  return (
    <main className={styles.page}>
      <Link href={base + "/docs"}>← {l.sidebar.allDocs}</Link>
      <h1>{l.sidebar.extensions}</h1>
      {(desk.query.isError || desk.mutation.isError || docs.isError) && (
        <p role="alert">{l.error}</p>
      )}
      {(Object.keys(extensions) as Extension[]).map((name) => (
        <div className={styles.row} key={name}>
          <label>
            <input
              type="checkbox"
              checked={toggle?.name === name ? toggle.checked : desk.enabled(name)}
              disabled={desk.mutation.isPending || !desk.query.isSuccess}
              onChange={(event) => {
                setToggle({ name, checked: event.target.checked });
                desk.mutation.mutate(
                  {
                    key: "extension:" + name,
                    value: event.target.checked ? null : { kind: "disabled", name },
                  },
                  { onSettled: () => setToggle(null) },
                );
              }}
            />
            {l[name]}
          </label>
          <small>{extensions[name].join(" · ")}</small>
        </div>
      ))}
      {enabled && (
        <section>
          <h2>{l.spaced}</h2>
          <p>{l.cardHint}</p>
          {docs.isPending ? (
            l.loading
          ) : !card ? (
            <p>{l.due}</p>
          ) : (
            <article>
              <Link href={docHref(base, card.doc.id, card.id)}>{card.doc.title}</Link>
              <h3>{card.text.replace(/#card\b/i, "")}</h3>
              {shown !== key ? (
                <button onClick={() => setShown(key)}>{l.answer}</button>
              ) : (
                <>
                  {hits
                    .filter((h) => h.doc.id === card.doc.id && h.parents.includes(card.id))
                    .map((h) => (
                      <p key={h.id}>{h.text}</p>
                    ))}
                  <div className={styles.actions}>
                    <button onClick={() => rate(false)}>{l.again}</button>
                    <button onClick={() => rate(true)}>{l.known}</button>
                  </div>
                </>
              )}
            </article>
          )}
        </section>
      )}
    </main>
  );
}
