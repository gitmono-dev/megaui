// megaui:apps/next-app/.../tags/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-16): lean releases list + draft dialog + publish
// (engine publishRelease via BFF); no asset upload (WA-19).
"use client";

import { WorkspaceLoading } from "../components/workspace-loading";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { Release } from "@megaui/core";
import { MegaApiError, megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { RoamComposer } from "@/components/roam-composer";
import { ReleaseCard, TargetPicker } from "./release-card";
import styles from "./tags.module.css";

const bodyFont = {
  color: MEGA_TOKENS.text,
  fontSize: "var(--mega-density-font-size)",
  fontWeight: 400,
} as const;

export default function TagsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tags = t.workspace.tags;
  const [draftOpen, setDraftOpen] = useState(false);
  const [targetSha, setTargetSha] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setOffset(0);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);
  const [tag, setTag] = useState("");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [toast, setToast] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const listQuery = useQuery({
    queryKey: [...megaQueryKeys.releases(), query, offset],
    placeholderData: keepPreviousData,
    queryFn: () => megaGet<{ items: Release[]; total: number; limit: number; latestId?: string }>("releases", {
      ...(query ? { q: query } : {}),
      ...(offset ? { offset: String(offset) } : {}),
    }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      megaPost<Release>("releases", {
        tag: tag.trim(),
        targetSha,
        title: title.trim(),
        ...(notes.trim() ? { notes: [notes.trim()] } : {}),
      }),
    onSuccess: () => {
      setDraftOpen(false);
      setTargetSha("");
      setSearch("");
      setQuery("");
      setOffset(0);
      setToast(null);
      setTag("");
      setTitle("");
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.releases() });
    },
    onError: error => setToast({ tone: "error", message: error instanceof MegaApiError && error.status === 400 ? tags.card.targetError : tags.draftDialog.genericError }),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => megaPost<Release>(["releases", id, "publish"]),
    onSuccess: () => {
      setToast({ tone: "success", message: tags.publishSuccess });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.releases() });
    },
    onError: (error) => {
      if (error instanceof MegaApiError && error.status === 409) {
        setToast({ tone: "error", message: tags.publishConflict });
        return;
      }
      setToast({ tone: "error", message: tags.publishError });
    },
  });

  if (listQuery.isPending) {
    return (
      <main aria-busy="true" data-mega-tags="page">
        <WorkspaceLoading label={tags.loading} variant="page" />
      </main>
    );
  }

  if (listQuery.isError) {
    return (
      <main data-mega-tags="page">
        <div role="alert" style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8], padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
          <p style={{ ...bodyFont, margin: 0 }}>{tags.error}</p>
          <button data-mega-tags="retry" onClick={() => void listQuery.refetch()} type="button">
            {tags.retry}
          </button>
        </div>
      </main>
    );
  }

  const { items: visible, total, limit, latestId } = listQuery.data;
  const now = new Date(listQuery.dataUpdatedAt).toISOString();

  return (
    <main data-mega-tags="page" style={{ ...bodyFont, padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
      <header className={styles.toolbar}>
        <h1 style={{ flex: 1, margin: 0, minWidth: 0 }}>{tags.title}</h1>
        <input aria-label={tags.card.search} placeholder={tags.card.search} type="search" value={search} onChange={event => setSearch(event.target.value)} />
        <button data-mega-tags="open-draft" onClick={() => setDraftOpen(true)} type="button">
          {tags.draftRelease}
        </button>
      </header>

      {toast ? (
        <div
          data-mega-tags="toast"
          data-mega-toast={toast.tone}
          role="status"
          style={{
            background: toast.tone === "error" ? MEGA_TOKENS.danger : MEGA_TOKENS.success,
            borderRadius: MEGA_RADIUS_TOKENS.md,
            color: MEGA_TOKENS.accentForeground,
            marginBottom: MEGA_SPACING_TOKENS[8],
            padding: MEGA_SPACING_TOKENS[8],
          }}
        >
          {toast.message}
        </div>
      ) : null}

      {draftOpen ? (
        <form
          data-mega-tags="draft-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (targetSha && !createMutation.isPending) createMutation.mutate();
          }}
          style={{
            background: MEGA_TOKENS.bg,
            border: `1px solid ${MEGA_TOKENS.border}`,
            borderRadius: MEGA_RADIUS_TOKENS.md,
            display: "grid",
            gap: MEGA_SPACING_TOKENS[8],
            marginBottom: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
            padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
          }}
        >
          <h2 style={{ fontSize: "var(--mega-section-title-size)", fontWeight: 650, margin: 0 }}>{tags.draftDialog.title}</h2>
          <label style={{ display: "grid", gap: MEGA_SPACING_TOKENS[4] }}>
            {tags.draftDialog.tagLabel}
            <input data-mega-tags="draft-tag" onChange={(event) => setTag(event.target.value)} required style={{ font: "inherit" }} value={tag} />
          </label>
          <label style={{ display: "grid", gap: MEGA_SPACING_TOKENS[4] }}>
            {tags.draftDialog.titleLabel}
            <input data-mega-tags="draft-title" onChange={(event) => setTitle(event.target.value)} required style={{ font: "inherit" }} value={title} />
          </label>
          <TargetPicker value={targetSha} onChange={setTargetSha} />
          <div style={{ display: "grid", gap: MEGA_SPACING_TOKENS[4] }}>
            {tags.draftDialog.notesLabel}
            <div style={{ background: MEGA_TOKENS.bg, border: `1px solid ${MEGA_TOKENS.border}`, borderRadius: "var(--mega-control-radius)", padding: "6px 10px" }}>
              <RoamComposer
                aria-label={tags.draftDialog.notesLabel}
                data-mega-tags="draft-notes"
                minHeight={96}
                onChange={setNotes}
                placeholder=""
                sendMode="mod-enter"
                value={notes}
              />
            </div>
          </div>
          <div style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8], justifyContent: "flex-end" }}>
            <button data-mega-tags="draft-cancel" onClick={() => { setDraftOpen(false); setTargetSha(""); }} type="button">
              {tags.draftDialog.cancel}
            </button>
            <button data-mega-tags="draft-submit" disabled={createMutation.isPending || !targetSha || !tag.trim() || !title.trim()} type="submit">
              {createMutation.isPending ? tags.draftDialog.submitting : tags.draftDialog.submit}
            </button>
          </div>
        </form>
      ) : null}

      {visible.length === 0 && <p role="status">{query ? tags.card.noMatch : tags.card.empty}</p>}
      <ul data-mega-tags="list" className={styles.list}>
        {visible.map(release => (
          <ReleaseCard
            key={release.id}
            release={release}
            latest={release.id === latestId}
            now={now}
            publishing={publishMutation.isPending}
            onPublish={id => publishMutation.mutate(id)}
          />
        ))}
      </ul>
      {(total > limit || offset > 0) && (
        <nav className={styles.pagination} aria-label={tags.viewAriaLabel}>
          <button type="button" disabled={!offset || listQuery.isPlaceholderData} onClick={() => setOffset(Math.max(0, offset - limit))}>{tags.previousPage}</button>
          <span>{Math.floor(offset / limit) + 1} / {Math.ceil(total / limit)}</span>
          <button type="button" disabled={offset + limit >= total || listQuery.isPlaceholderData} onClick={() => setOffset(offset + limit)}>{tags.nextPage}</button>
        </nav>
      )}
    </main>
  );
}
