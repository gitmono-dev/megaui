"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { docWorkspaceLabels } from "@megaui/i18n";
import type { BlockTools } from "@megaui/ui/content/editor";
import type { DocComment } from "@megaui/core";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import styles from "./doc-tools.module.css";

type Snapshot = { type: string; version: number; text?: string; children?: Snapshot[] };
type Version = {
  id: string;
  createdAt: string;
  author?: string;
  revision: number;
  snapshot: Snapshot;
};
type Activity = {
  versions: Version[];
  reactions: { emoji: string; mine: boolean; name?: string }[];
};
function text(node: Snapshot): string {
  return node.text ?? node.children?.map(text).join("") ?? "";
}

export function BlockActivity({
  doc,
  block,
  close,
  tools,
}: {
  doc: string;
  block: string;
  close: () => void;
  tools: BlockTools;
}) {
  const { locale, t } = useTranslation();
  const l = docWorkspaceLabels[locale];
  const ref = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const path = ["docs", doc, "activity", block];
  const query = useQuery({
    queryKey: path,
    queryFn: () => megaGet<Activity>(path),
    refetchInterval: 5000,
    retry: 2,
  });
  const react = useMutation({
    mutationFn: (v: { emoji: string; active: boolean }) => megaPost<Activity>(path, v),
    onSuccess: (data) => client.setQueryData(path, data),
  });
  const commentKey = megaQueryKeys.docComments(doc);
  const comments = useQuery({
    queryKey: commentKey,
    queryFn: () => megaGet<DocComment[]>(["docs", doc, "comments"]),
  });
  const [draft, setDraft] = useState("");
  const post = useMutation({
    mutationFn: () => megaPost(["docs", doc, "comments"], { body: draft.trim(), blockId: block }),
    onSuccess: () => {
      setDraft("");
      void client.invalidateQueries({ queryKey: commentKey });
      void client.invalidateQueries({ queryKey: megaQueryKeys.docs() });
    },
  });
  const [expected] = useState(() => tools.fingerprint(block));
  const [error, setError] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const versions = query.data?.versions ?? [];
  const first = versions.at(-1);
  const last = versions[0];
  function by(v?: Version) {
    return v?.revision
      ? (v.author ?? l.unknown) + " · " + new Date(v.createdAt).toLocaleString(locale)
      : l.unknown;
  }
  return (
    <dialog className={styles.popup} ref={ref} aria-label={l.activity} onClose={close}>
      <div className={styles.bar} style={{ justifyContent: "space-between" }}>
        <strong>{l.activity}</strong>
        <Link
          href={"/" + locale + "/workspace/docs/imagine?" + new URLSearchParams({ doc, block })}
        >
          {t.workspace.docs.sidebar.imagine}
        </Link>
        <button type="button" onClick={close}>
          {l.close}
        </button>
      </div>
      <h3>{t.workspace.docs.blockComments}</h3>
      {comments.data
        ?.filter((row) => row.blockId === block)
        .map((row) => (
          <p key={row.id}>
            <strong>{row.author.displayName}</strong> {row.body}
          </p>
        ))}
      <form
        className={styles.bar}
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim() && !post.isPending) post.mutate();
        }}
      >
        <input
          aria-label={t.workspace.docs.blockComments}
          value={draft}
          disabled={post.isPending}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button disabled={!draft.trim() || post.isPending}>{t.workspace.docs.postComment}</button>
      </form>
      {(comments.isError || post.isError) && <p role="alert">{l.failed}</p>}
      {query.isPending ? (
        t.workspace.docs.loading
      ) : query.isError ? (
        <p role="alert">
          {l.loadFailed} <button onClick={() => query.refetch()}>{l.retry}</button>
        </p>
      ) : (
        <>
          <p>
            {l.created} · {by(first)}
          </p>
          <p>
            {l.edited} · {by(last)}
          </p>
          <div aria-label={l.reactions} className={styles.bar}>
            {["👍", "❤️", "🎉", "😄", "👀", "🚀", "👎", "😕"].map((emoji) => {
              const votes = query.data.reactions.filter((v) => v.emoji === emoji);
              const mine = votes.some((v) => v.mine);
              return (
                <button
                  type="button"
                  key={emoji}
                  aria-pressed={mine}
                  title={votes.map((v) => v.name).join(", ")}
                  disabled={react.isPending}
                  onClick={() => react.mutate({ emoji, active: !mine })}
                >
                  {emoji} {votes.length || ""}
                </button>
              );
            })}
          </div>
          {react.isError && <p role="alert">{l.failed}</p>}
          {error && <p role="alert">{l.changed}</p>}
          {versions.map((v, index) => (
            <section key={v.id} className={styles.revision}>
              <small>{v.revision ? by(v) : l.baseline}</small>
              <p>{text(v.snapshot) || l.emptyBlock}</p>
              {index > 0 && v.snapshot.type === "mega-block" && (
                <button
                  type="button"
                  onClick={() => {
                    if (tools.restore(block, v.snapshot, expected)) close();
                    else setError(true);
                  }}
                >
                  {l.restore}
                </button>
              )}
            </section>
          ))}
        </>
      )}
    </dialog>
  );
}
