import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitCommitHorizontal, Package, Tag } from "lucide-react";
import { useState } from "react";
import type { Release } from "@megaui/core";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { ShellAvatar } from "@megaui/ui/shell";
import { MarkdownContent } from "@/components/markdown-content";
import { useTranslation } from "@/hooks/use-translation";
import { RelativeTime } from "../docs/components/relative-time";
import styles from "./tags.module.css";

interface Commit {
  sha: string;
  message: string;
  author: string;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function TargetPicker({ value, onChange }: { value: string; onChange: (sha: string) => void }) {
  const { t } = useTranslation();
  const tags = t.workspace.tags;
  const [manual, setManual] = useState(false);
  const targets = useQuery({
    queryKey: ["mega", "release-targets"],
    queryFn: () => megaGet<Commit[]>(["releases", "targets"]),
    retry: false,
  });
  return (
    <div className={styles.picker}>
      <label>
        {tags.card.target}
        <select
          data-mega-tags="target-select"
          value={manual ? "manual" : value}
          onChange={event => {
            const next = event.target.value;
            setManual(next === "manual");
            onChange(next === "manual" ? "" : next);
          }}
        >
          <option value="">{tags.card.choose}</option>
          {targets.data?.map(commit => (
            <option key={commit.sha} value={commit.sha}>{commit.sha.slice(0, 7)} · {commit.message} · {commit.author}</option>
          ))}
          <option value="manual">{tags.card.other}</option>
        </select>
      </label>
      {manual && (
        <input aria-label={tags.card.other} value={value} required pattern="[0-9A-Fa-f]{40}|[0-9A-Fa-f]{64}" onChange={event => onChange(event.target.value.trim())} />
      )}
      {targets.isError && !manual && (
        <div role="alert">{tags.card.loadError} <button type="button" onClick={() => void targets.refetch()}>{tags.retry}</button></div>
      )}
    </div>
  );
}

function BindTarget({ id }: { id: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [sha, setSha] = useState("");
  const link = useMutation({
    mutationFn: () => megaPost<Release>(["releases", id, "target"], { targetSha: sha }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: megaQueryKeys.releases() }),
  });
  return (
    <form className={styles.binding} onSubmit={event => {
      event.preventDefault();
      if (sha && !link.isPending) link.mutate();
    }}>
      <TargetPicker value={sha} onChange={setSha} />
      <button data-mega-tags="bind" type="submit" disabled={!sha || link.isPending}>{t.workspace.tags.card.bind}</button>
      {link.isError && <span role="alert">{t.workspace.tags.card.targetError}</span>}
    </form>
  );
}

function CommitInfo({ sha }: { sha: string }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const info = useQuery({
    queryKey: ["mega", "release-targets", sha],
    queryFn: () => megaGet<Commit>(["releases", "targets"], { sha }),
    enabled: expanded && (sha.length === 40 || sha.length === 64),
    retry: false,
  });
  return (
    <details className={styles.commit} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary title={t.workspace.tags.card.details + " · " + sha}>
        <GitCommitHorizontal size={16} aria-hidden="true" /><code>{sha.slice(0, 7)}</code>
      </summary>
      <div><code>{sha}</code>{info.data && <span>{info.data.message} · {info.data.author}</span>}
        {info.isError && <span role="alert">{t.workspace.tags.card.targetError}</span>}
      </div>
    </details>
  );
}

interface ReleaseCardProps {
  release: Release;
  latest: boolean;
  now: string;
  publishing: boolean;
  onPublish: (id: string) => void;
}

export function ReleaseCard({ release, latest, now, publishing, onPublish }: ReleaseCardProps) {
  const { t, locale } = useTranslation();
  const tags = t.workspace.tags;
  const draft = release.state === "draft";
  const bound = !/^0*$/.test(release.targetSha?.trim() ?? "");
  const actor = draft ? release.author : release.publisher ?? release.author;
  const when = draft ? release.createdAt : release.publishedAt;
  const status = draft ? tags.card.draft : release.prerelease ? tags.pillPrerelease : latest ? tags.pillLatest : tags.card.published;

  return (
    <li className={styles.card} data-mega-tags="card" data-status={release.state}>
      <header className={styles.heading}>
        <h2>{release.title}</h2>
        <span className={styles.badge} data-mega-tags={draft ? "draft-badge" : "published-badge"} data-latest={latest}>
          {status}
        </span>
        {draft && bound && (
          <button data-mega-tags="publish" data-state={release.state} disabled={publishing} onClick={() => onPublish(release.id)} type="button">
            {tags.publish}
          </button>
        )}
      </header>
      <div className={styles.byline}>
        <span>
          <ShellAvatar user={actor} size={22} />
          {draft ? tags.card.drafted : release.publisher ? tags.card.released : tags.card.author}
          <strong>{actor.displayName}</strong>
          {when && <span title={new Date(when).toLocaleString(locale)}>· <RelativeTime locale={locale} value={when} now={now} /></span>}
        </span>
        <span data-mega-tags="card-tag"><Tag aria-hidden="true" size={15} />{release.tag}</span>
        {bound ? <CommitInfo sha={release.targetSha} /> : (
          <span data-mega-tags="unbound"><GitCommitHorizontal size={16} aria-hidden="true" />{tags.card.unbound}</span>
        )}
      </div>
      {draft && !bound && <BindTarget id={release.id} />}
      {(release.notes.length > 0 || release.commitsSince > 0) && (
        <div className={styles.notes} data-mega-content="release-notes">
          {release.commitsSince > 0 && <span>{tags.card.commitsSince.replace("{count}", String(release.commitsSince)).replace("{since}", release.sinceTag ?? release.tag)}</span>}
          {release.notes.map(note => <MarkdownContent key={note.id} text={note.text} />)}
        </div>
      )}
      {release.assets.length > 0 && (
        <details className={styles.assets}>
          <summary>{tags.card.assets.title} <span>{release.assets.length}</span></summary>
          <ul>
            {release.assets.map(asset => (
              <li key={asset.id}>
                <Package size={15} aria-hidden="true" />
                <a href={asset.downloadUrl}>{asset.name}</a>
                <span>{formatBytes(asset.sizeBytes)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
