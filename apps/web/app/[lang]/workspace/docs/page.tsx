// megaui:apps/next-app/app/[lang]/workspace/docs/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-12):
// - Library chrome matches v6 / DC-01 (sidebar + masonry cards + ⌘F + sort).
// - Folder/tag catalogs are derived from live docs (no DOC_FOLDERS / DOC_TAGS fixtures).
// - Create still opens the reader, not /edit.
// - The list and task views use the same readable documents as the grid.
"use client";

import { WorkspaceLoading } from "../components/workspace-loading";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import type { Doc } from "@megaui/core";
import { isMegaDocLinksQueryKey, MegaApiError, megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { authClient } from "@/lib/auth-client";
import { useTranslation } from "@/hooks/use-translation";

import { DocDeleteDialog } from "./components/doc-delete-dialog";
import { deleteStaleCollabIndexedDb } from "./components/doc-writer";
import {
  catalogsFromDocs,
  filterDocs,
  sortDocs,
  type DocsScope,
  type DocsSort,
} from "./components/docs-filter";
import { useDocUpdates, announceDocChange } from "./components/doc-panels";
import { DocFinder } from "./components/doc-finder";
import { DocLibraryList } from "./components/doc-library-list";
import { DocsGrid } from "./components/docs-grid";
import { DocsHeader } from "./components/docs-header";
import { DocsSidebar } from "./components/docs-sidebar";
import { NewDocDialog } from "./components/new-doc-dialog";

function scopeFromParams(searchParams: URLSearchParams | null, userId: string): DocsScope {
  const filter = searchParams?.get("filter");
  const folder = searchParams?.get("folder");
  const tag = searchParams?.get("tag");
  if (filter === "shared") return { kind: "shared", userId };
  if (filter === "starred") return { kind: "starred" };
  if (folder) return { kind: "folder", folderId: folder };
  if (tag) return { kind: "tag", tagId: tag };
  return { kind: "all" };
}

function DocsLibraryContent() {
  const { locale, t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  useDocUpdates();
  const docsText = t.workspace.docs;
  const workspaceBase = `/${locale}/workspace`;
  const [now] = useState(() => new Date().toISOString());
  const [dialogOpen, setDialogOpen] = useState(searchParams?.get("new") === "1");
  const [deleteTarget, setDeleteTarget] = useState<Doc | null>(null);
  const [deleteToast, setDeleteToast] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const view = searchParams?.get('view') ?? null;
  const scope = scopeFromParams(searchParams, authClient.useSession().data?.user.id ?? "");
  const urlSearch = searchParams?.get("q") ?? "";
  const [search, setSearch] = useState(urlSearch);
  useEffect(() => {
    setSearch(urlSearch);
  }, [urlSearch]);
  const sort: DocsSort = searchParams?.get("sort") === "title" ? "title" : "updated";

  const setParams = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    for (const [key, value] of Object.entries(patch)) {
      if (value == null || value === "") params.delete(key);
      else params.set(key, value);
    }
    params.delete("new");
    if ("filter" in patch && view === "tasks") params.delete("view");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const setScope = (next: DocsScope) => {
    switch (next.kind) {
      case "all":
        setParams({ filter: null, folder: null, tag: null });
        return;
      case "shared":
        setParams({ filter: "shared", folder: null, tag: null });
        return;
      case "starred":
        setParams({ filter: "starred", folder: null, tag: null });
        return;
      case "folder":
        setParams({ filter: null, folder: next.folderId, tag: null });
        return;
      case "tag":
        setParams({ filter: null, folder: null, tag: next.tagId });
        return;
      default: {
        const exhaustive: never = next;
        return exhaustive;
      }
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "f") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    container.addEventListener("keydown", onKeyDown);
    return () => container.removeEventListener("keydown", onKeyDown);
  }, []);

  const listQuery = useQuery({
    queryKey: megaQueryKeys.docs(),
    queryFn: () => megaGet<Doc[]>("docs"),
    retry: (count, error) => !(error instanceof MegaApiError && error.status === 404) && count < 2,
  });

  const starMutation = useMutation({
    mutationFn: (docId: string) => megaPost<Doc>(["docs", docId, "toggle-star"]),
    onSuccess: (doc) => {
      queryClient.setQueryData<Doc[]>(megaQueryKeys.docs(), (current) =>
        current?.map((row) => (row.id === doc.id ? doc : row)) ?? current,
      );
      queryClient.setQueryData(megaQueryKeys.doc(doc.id), doc);
    },
  });

  const createMutation = useMutation({
    mutationFn: (input: { folderId?: string; title: string }) => megaPost<Doc>("docs", input),
    onSuccess: (doc) => {
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.docs() });
      setDialogOpen(false);
      router.push(`${workspaceBase}/docs/${encodeURIComponent(doc.id)}`);
    },
  });

  const deleteDialogLabels = t.workspace.docDetail.toolbar.deleteDialog;
  const deleteMutation = useMutation({
    mutationFn: (doc: Doc) =>
      megaPost<{
        deleted: boolean;
        unlinkedDocIds?: string[];
        unlinkedReferenceCount?: number;
      }>(["docs", doc.id, "delete"]),
    onSuccess: (result, doc) => {
      announceDocChange();
      deleteStaleCollabIndexedDb(doc.id, doc.botWriteEpoch ?? 1);
      queryClient.setQueryData<Doc[]>(megaQueryKeys.docs(), (current) =>
        current?.filter((row) => row.id !== doc.id) ?? current,
      );
      queryClient.removeQueries({ queryKey: megaQueryKeys.doc(doc.id) });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.docs() });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.home() });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.workspace() });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.titleIndex() });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.contentLinkGraph() });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.embedResolves() });
      for (const refDocId of result.unlinkedDocIds ?? []) {
        void queryClient.invalidateQueries({ queryKey: megaQueryKeys.doc(refDocId) });
      }
      void queryClient.invalidateQueries({
        predicate: (query) => isMegaDocLinksQueryKey(query.queryKey),
      });
      setDeleteTarget(null);
      const count = result.unlinkedReferenceCount ?? 0;
      setDeleteToast({
        tone: "success",
        message:
          count > 0
            ? deleteDialogLabels.deletedWithUnlink.replace("{count}", String(count))
            : deleteDialogLabels.deleted,
      });
    },
    onError: (error) => {
      setDeleteTarget(null);
      const message =
        error instanceof MegaApiError && error.status === 403
          ? t.errors.mega.forbidden
          : deleteDialogLabels.deleteFailed;
      setDeleteToast({ tone: "error", message });
    },
  });

  const createError = createMutation.error instanceof MegaApiError && createMutation.error.code === "TITLE_CONFLICT"
    ? docsText.apiErrors.TITLE_CONFLICT
    : null;

  const docs = listQuery.data ?? [];
  const catalogs = useMemo(
    () => catalogsFromDocs(docs, docsText.sidebar.unsorted),
    [docs, docsText.sidebar.unsorted],
  );
  const rows = useMemo(() => sortDocs(filterDocs(docs, scope, search), sort), [docs, scope, search, sort]);

  const scopeTitle = (() => {
    switch (scope.kind) {
      case "all":
        return docsText.header.allTitle;
      case "shared":
        return docsText.sidebar.shared;
      case "starred":
        return docsText.sidebar.starred;
      case "folder":
        return catalogs.folders.find((folder) => folder.id === scope.folderId)?.name ?? docsText.header.allTitle;
      case "tag":
        return catalogs.tags.find((tag) => tag.id === scope.tagId)?.name ?? docsText.header.allTitle;
      default: {
        const exhaustive: never = scope;
        return exhaustive;
      }
    }
  })();

  const openDoc = (doc: Doc) => {
    router.push(`${workspaceBase}/docs/${encodeURIComponent(doc.id)}`);
  };

  const emptyLabel = scope.kind === "starred" ? docsText.sidebar.starredEmpty : docsText.empty;

  return (
    <div
      data-mega-docs="page"
      ref={containerRef}
      style={{ display: "flex", height: "100%", minHeight: 0 }}
      tabIndex={-1}
    >
      <DocsSidebar
        docs={docs}
        folders={catalogs.folders}
        labels={docsText.sidebar}
        onNewDoc={() => setDialogOpen(true)}
        onOpenDoc={openDoc}
        onTool={(tool) => router.push(workspaceBase + "/docs/" + tool)}
        onShared={() => setScope({ kind: "shared", userId: "" })}
        onTasks={() => setParams({view: view === "tasks" ? null : "tasks"})}
        tasks={view === "tasks"}
        onScopeChange={setScope}
        scope={scope}
        tags={catalogs.tags}
      />
      <div
        style={{
          background: MEGA_TOKENS.subtle,
          display: "flex",
          flex: 1,
          flexDirection: "column",
          minHeight: 0,
          minWidth: 0,
        }}
      >
        <DocsHeader
          authorCount={new Set(docs.map((doc) => doc.author.id)).size}
          docCount={rows.length}
          folderCount={new Set(docs.map((doc) => doc.folderId).filter(Boolean)).size}
          labels={docsText.header}
          onNewDoc={() => setDialogOpen(true)}
          onSearchChange={(value) => {
            setSearch(value);
            const url=new URL(window.location.href);
            if(value)url.searchParams.set("q",value);
            else url.searchParams.delete("q");
            window.history.replaceState(null,"",url);
          }}
          onSortToggle={() => setParams({ sort: sort === "updated" ? "title" : null })}
          search={search}
          searchInputRef={searchInputRef}
          sort={sort}
          list={view === "list"}
          onViewChange={list => setParams({view: list ? "list" : null})}
          title={view === "tasks" ? docsText.sidebar.tasks : scopeTitle}
        />
        <DocFinder searchInput={searchInputRef} search={search} />
        {deleteToast ? (
          <div
            data-mega-docs="toast"
            data-mega-toast={deleteToast.tone}
            role="status"
            style={{
              background: deleteToast.tone === "error" ? MEGA_TOKENS.danger : MEGA_TOKENS.success,
              color: MEGA_TOKENS.accentForeground,
              fontSize: "calc(var(--mega-density-font-size) - 1px)",
              padding: `${MEGA_SPACING_TOKENS[6]} calc(${MEGA_SPACING_TOKENS[8]} * 3)`,
            }}
          >
            {deleteToast.message}
          </div>
        ) : null}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2.5) calc(${MEGA_SPACING_TOKENS[8]} * 3) calc(${MEGA_SPACING_TOKENS[8]} * 5)`,
          }}
        >
          {listQuery.isPending ? (
            <WorkspaceLoading label={docsText.loading} />
          ) : listQuery.isError ? (
            <div role="alert" style={{ alignItems: "center", display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
              <p style={{ color: MEGA_TOKENS.muted, margin: 0 }}>{docsText.error}</p>
              <button data-mega-docs="retry" onClick={() => void listQuery.refetch()} type="button">
                {docsText.retry}
              </button>
            </div>
          ) : (
            <>
            {view !== "tasks" && view !== "list" && <DocsGrid
              docs={rows}
              emptyLabel={emptyLabel}
              labels={docsText.card}
              locale={locale}
              now={now}
              onDelete={(doc) => {
                setDeleteToast(null);
                setDeleteTarget(doc);
              }}
              onOpen={openDoc}
              onToggleStar={(doc) => starMutation.mutate(doc.id)}
            />}
            {(view === "tasks" || view === "list" || search.trim()) && <DocLibraryList
              view={view} docs={docs} rows={rows} scoped={filterDocs(docs, scope, "")} search={search} />}
            </>
          )}
        </div>
      </div>

      <NewDocDialog
        errorMessage={createError}
        folders={catalogs.folders}
        labels={docsText.newDialog}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            createMutation.reset();
            if (searchParams?.get("new")) setParams({ new: null });
          }
        }}
        onSubmit={(input) => createMutation.mutate(input)}
        open={dialogOpen}
        submitting={createMutation.isPending}
      />

      {deleteTarget ? (
        <DocDeleteDialog
          deleting={deleteMutation.isPending}
          docTitle={deleteTarget.title}
          labels={deleteDialogLabels}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => deleteMutation.mutate(deleteTarget)}
        />
      ) : null}
    </div>
  );
}

export default function DocsPage() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<main aria-busy="true" data-mega-docs="page"><WorkspaceLoading label={t.workspace.docs.loading} variant="page" /></main>}>
      <DocsLibraryContent />
    </Suspense>
  );
}
