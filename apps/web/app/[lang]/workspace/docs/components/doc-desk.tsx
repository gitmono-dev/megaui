"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Doc } from "@megaui/core";
import { docWorkspaceLabels } from "@megaui/i18n";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { authClient } from "@/lib/auth-client";
import { useTranslation } from "@/hooks/use-translation";
import { docHref, readOutline } from "./doc-discovery";
import styles from "./doc-tools.module.css";

export const commands = ["find", "today", "graph", "desk", "pin", "save", "commands"] as const;
export type Action = (typeof commands)[number];
export type Keys = Partial<Record<Action, string>>;
export type Item =
  | { kind: "pin"; doc: string; block?: string }
  | { kind: "set"; doc: string; panels: string[] }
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
  const pages = Array.isArray(docs.data) ? docs.data : [];
  const outline = readOutline(pages).hits;
  return (
    <main
      style={{
        padding: "24px clamp(12px,4vw,64px)",
        overflowY: "auto",
        width: "100%",
        color: "var(--mega-text)",
      }}
    >
      <Link href={base + "/docs"}>← {t.workspace.docs.pageName}</Link>
      <h1>{l.desk}</h1>
      <form
        className={styles.bar}
        style={{ paddingInline: 0 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && !create.isPending) create.mutate();
        }}
      >
        <input
          aria-label={l.newNote}
          placeholder={t.workspace.docs.pageName}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button disabled={!title.trim() || create.isPending}>{l.newNote}</button>
      </form>
      {(desk.query.isError || docs.isError) && <p role="alert">{l.loadFailed}</p>}
      {(desk.mutation.isError || create.isError) && <p role="alert">{l.failed}</p>}
      {desk.query.isPending || docs.isPending ? (
        <p>{t.workspace.docs.loading}</p>
      ) : (
        ["pin", "set"].map((kind) => {
          const entries = desk.entries.filter((entry) => entry.value.kind === kind);
          return (
            <section key={kind}>
              <h2>
                {kind === "pin" ? l.items : l.sets} · {entries.length}
              </h2>
              {kind === "pin" && !entries.length && <p>{l.empty}</p>}
              <div className={styles.deskGrid}>
                {entries.map(({ key, value }) => {
                  if (value.kind === "keys") return null;
                  const doc = pages.find((page) => page.id === value.doc);
                  const block = value.kind === "pin" ? value.block : undefined;
                  const hit = block
                    ? outline.find((row) => row.id === block && row.doc.id === value.doc)
                    : undefined;
                  const params = new URLSearchParams();
                  if (value.kind === "set")
                    value.panels.forEach((panel) => params.append("panel", panel));
                  return (
                    <article key={key}>
                      {doc && (!block || hit) ? (
                        <Link
                          href={docHref(base, doc.id, block) + (params.size ? "?" + params : "")}
                        >
                          <strong>{doc.title}</strong>
                          {hit && <p>{[...hit.path, hit.text || l.emptyBlock].join(" › ")}</p>}
                          {value.kind === "set" && (
                            <p>
                              {value.panels.length} · {l.sets}
                            </p>
                          )}
                        </Link>
                      ) : (
                        <span>{l.unavailable}</span>
                      )}
                      <button
                        disabled={desk.mutation.isPending}
                        type="button"
                        onClick={() => desk.mutation.mutate({ key, value: null })}
                      >
                        {l.remove}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      )}
    </main>
  );
}
