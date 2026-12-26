"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import { announceDocChange } from "../components/doc-discovery";
import styles from "../components/doc-utilities.module.css";

type Deleted = { id: string; title: string; purgeAt: string };
export default function Trash() {
  const { locale, t } = useTranslation();
  const l = t.workspace.docs;
  const user = authClient.useSession().data?.user.id;
  const key = ["docs-trash", user];
  const client = useQueryClient();
  const trash = useQuery({
    queryKey: key,
    queryFn: () => megaGet<Deleted[]>(["docs", "trash"]),
    enabled: !!user,
  });
  const update = useMutation({
    mutationFn: ({ id, ...data }: { id: string; action: "restore" | "purge"; title?: string }) =>
      megaPost(["docs", id, "trash"], data),
    onSuccess: async (_, item) => {
      announceDocChange();
      for (const queryKey of [
        megaQueryKeys.docs(),
        megaQueryKeys.doc(item.id),
        megaQueryKeys.titleIndex(),
        megaQueryKeys.contentLinkGraph(),
        megaQueryKeys.embedResolves(),
      ])
        void client.invalidateQueries({ queryKey });
      await client.invalidateQueries({ queryKey: key });
    },
  });
  return (
    <main className={styles.page}>
      <Link href={"/" + locale + "/workspace/docs"}>← {l.sidebar.allDocs}</Link>
      <h1>{l.sidebar.trash}</h1>
      <p>{l.retention}</p>
      {trash.isPending && <p>{l.loading}</p>}
      {trash.isError && <p role="alert">{l.error}</p>}
      {update.isError && (
        <p role="alert">
          {l.error} {l.renameHint}
        </p>
      )}
      {trash.data?.length === 0 && <p>{l.trashEmpty}</p>}
      {trash.data?.map((row) => (
        <form
          key={row.id}
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate({
              id: row.id,
              action: "restore",
              title: String(new FormData(event.currentTarget).get("title")),
            });
          }}
        >
          <input
            name="title"
            required
            defaultValue={row.title}
            aria-label={l.restoreAs + " " + row.title}
          />
          <time>
            {l.purgeDoc} · {new Date(row.purgeAt).toLocaleString(locale)}
          </time>
          <button disabled={update.isPending}>{l.restoreDoc}</button>
          <button
            className={styles.danger}
            disabled={update.isPending}
            type="button"
            onClick={() => {
              if (window.confirm(l.confirmPurge + " " + row.title))
                update.mutate({ id: row.id, action: "purge" });
            }}
          >
            {l.purgeDoc}
          </button>
        </form>
      ))}
    </main>
  );
}
