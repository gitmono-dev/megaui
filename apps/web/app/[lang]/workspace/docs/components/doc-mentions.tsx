"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { announceDocChange, docHref } from "./doc-discovery";
import styles from "./doc-tools.module.css";

type Undo = { id: string; body: string; revision: number; epoch: number };
interface Source {
  id: string;
  title: string;
  canEdit: boolean;
  revision: number;
  items: { blockId: string; key: string; snippet: string; path: string[] }[];
}
export function DocMentions({
  id,
  title,
  write,
  signedIn,
}: {
  id: string;
  title: string;
  write: boolean;
  signedIn: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const { t, locale } = useTranslation();
  const labels = t.workspace.docs;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...megaQueryKeys.doc(id), "mentions", title],
    queryFn: () => megaGet<{ sources: Source[] }>(["docs", id, "mentions"]),
    enabled: open,
    retry: false,
  });
  const sources = query.isSuccess && Array.isArray(query.data.sources) ? query.data.sources : [];
  const batches = sources
    .filter((s) => signedIn && s.canEdit)
    .map((source) => ({
      source,
      keys: source.items
        .map((i) => i.key)
        .filter((key) => !excluded.includes(source.id + ":" + key)),
    }))
    .filter((batch) => batch.keys.length);
  const [last, setLast] = useState<{ converted: number; failed: string[]; undo: Undo[] } | null>(
    null,
  );
  const link = useMutation({
    mutationFn: async (requests: typeof batches) => {
      const undo: Undo[] = [];
      const failed: string[] = [];
      let converted = 0;
      for (const { source, keys } of requests) {
        try {
          const result = await megaPost<{ converted: number; undo: Undo }>(
            ["docs", id, "mentions"],
            { title, id: source.id, revision: source.revision, keys },
          );
          converted += result.converted;
          undo.push(result.undo);
        } catch {
          failed.push(source.title);
        }
      }
      return { converted, failed, undo };
    },
    onSuccess: setLast,
    onSettled: () => {
      setPreview(false);
      setExcluded([]);
      announceDocChange();
      void client.invalidateQueries({ queryKey: megaQueryKeys.docs() });
      void client.invalidateQueries({ queryKey: megaQueryKeys.docBacklinks(id) });
      void client.invalidateQueries({ queryKey: megaQueryKeys.contentLinkGraph() });
      void client.invalidateQueries({ queryKey: megaQueryKeys.embedResolves() });
    },
  });
  const undo = useMutation({
    mutationFn: async (items: Undo[]) => {
      const failed: Undo[] = [];
      for (const item of items) {
        try {
          await megaPost(["docs", item.id, "undo-mentions"], item);
        } catch {
          failed.push(item);
        }
      }
      return failed;
    },
    onSuccess: (failed) => {
      setLast(
        failed.length
          ? { converted: 0, undo: failed, failed: [labels.apiErrors.MEGA_CONFLICT] }
          : null,
      );
      announceDocChange();
      for (const queryKey of [
        megaQueryKeys.docs(),
        megaQueryKeys.docBacklinks(id),
        megaQueryKeys.contentLinkGraph(),
        megaQueryKeys.embedResolves(),
      ])
        void client.invalidateQueries({ queryKey });
    },
  });
  const rebuild = useMutation({
    mutationFn: () => megaPost(["docs", id, "rebuild-indexes"]),
    onSuccess: () => {
      announceDocChange();
      for (const queryKey of [
        megaQueryKeys.docs(),
        ["mega", "links", "backlinks"],
        megaQueryKeys.contentLinkGraph(),
      ])
        void client.invalidateQueries({ queryKey });
    },
  });
  return (
    <details
      data-mega-docs="incoming"
      className={styles.references}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {labels.incoming}
        {query.isSuccess && (
          <span className={styles.mentionCount}> · {sources.reduce((n, s) => n + s.items.length, 0)}</span>
        )}
      </summary>
      {query.isPending && labels.loading}
      {(query.isError || rebuild.isError) && <p role="alert">{labels.error}</p>}
      {link.isError && <p role="alert">{labels.apiErrors.MEGA_CONFLICT}</p>}
      <div className={styles.bar}>
        {last && (
          <span role="status">
            {labels.converted} · {last.converted}
          </span>
        )}
        {last && last.failed.length > 0 && (
          <span role="alert">
            {labels.skippedMention} · {last.failed.join(", ")} · {labels.apiErrors.MEGA_CONFLICT}
          </span>
        )}
        {last && last.undo.length > 0 && (
          <button
            type="button"
            disabled={link.isPending || undo.isPending}
            onClick={() => undo.mutate(last.undo)}
          >
            {labels.undoMention}
          </button>
        )}
        {sources.some((s) => signedIn && s.canEdit) && (
          <button
            type="button"
            aria-pressed={preview}
            onClick={() => {
              setExcluded([]);
              setPreview(!preview);
            }}
          >
            {labels.previewAll}
          </button>
        )}
        {preview && (
          <button
            type="button"
            disabled={!batches.length || link.isPending || undo.isPending}
            onClick={() => link.mutate(batches)}
          >
            {labels.confirmAll} ({batches.reduce((n, b) => n + b.keys.length, 0)})
          </button>
        )}
        {write && (
          <button type="button" disabled={rebuild.isPending} onClick={() => rebuild.mutate()}>
            {rebuild.isSuccess ? labels.refreshed : labels.reindex}
          </button>
        )}
      </div>
      {sources.map((s) => (
        <section key={s.id}>
          <strong>{s.title}</strong>
          {s.items.map((item) => {
            const key = s.id + ":" + item.key;
            return (
              <div key={item.key} className={styles.bar}>
                {preview && signedIn && s.canEdit && (
                  <input
                    type="checkbox"
                    aria-label={item.snippet}
                    checked={!excluded.includes(key)}
                    onChange={(event) =>
                      setExcluded(
                        event.target.checked
                          ? excluded.filter((k) => k !== key)
                          : [...excluded, key],
                      )
                    }
                  />
                )}
                <Link href={docHref("/" + locale + "/workspace", s.id, item.blockId)}>
                  {item.path?.length ? <small>{item.path.join(" › ")} › </small> : null}
                  {item.snippet}
                </Link>
                {signedIn && s.canEdit && !preview && (
                  <button
                    type="button"
                    disabled={link.isPending || undo.isPending}
                    onClick={() => link.mutate([{ source: s, keys: [item.key] }])}
                  >
                    {labels.linkOne}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </details>
  );
}
