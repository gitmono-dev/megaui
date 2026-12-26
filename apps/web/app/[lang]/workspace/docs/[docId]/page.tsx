// megaui:apps/next-app/app/[lang]/workspace/docs/[docId]/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-12 / DC-02 chrome / RO-01 / RO-04):
// - Three-column page (TOC | toolbar+article | meta) using library tokens.
// - Signed-in latest page mounts DocWriter; `?v=` and guests stay reader-only.
// - Paper chrome: shared detail-title, no editor card border, chips in toolbar.
// - Share stays fail-closed (dialog + copy link), not silent clipboard / default-open.
// - Linked / Unlinked references sit below the outliner and above comments.
// - Comments stay below the outliner (DC-03 composer). Snapshot restore via save.
// - No CE-102 side panel / live embed catalog / fixture tags.
"use client";

import { WorkspaceLoading } from "../../components/workspace-loading";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { extractBlockSubtreeJSON, type Doc, type DocComment } from "@megaui/core";
import { MegaApiError, isMegaDocLinksQueryKey, megaGet, megaMutationInvalidations, megaPost, megaQueryKeys } from "@megaui/ui/query";
import {
  DocReferenceTitles,
  InlineEmbedContext,
  type InlineSource,
} from "@megaui/ui/content/editor";
import { BlockSidePanel, DocReferenceBadges, MegaContentReader } from "@megaui/ui/content/reader";
import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";

import { docWorkspaceLabels } from "@megaui/i18n";
import { DocFinder } from "../components/doc-finder";
import {
  announceDocChange,
  useDocSession,
  useDocUpdates,
  PagePanel,
  useDocPanels,
  MirrorTarget,
  panelKey,
  type Panel,
} from "../components/doc-panels";
import tools from "../components/doc-tools.module.css";
import { DocViews } from "../components/doc-views";
import { DocArticle } from "../components/doc-article";
import { docCountLabel } from "../components/doc-count";
import { DocComments } from "../components/doc-comments";
import { DocDeleteDialog } from "../components/doc-delete-dialog";
import { DocMentions } from "../components/doc-mentions";
import { DocMetaSidebar } from "../components/doc-meta-sidebar";
import { DocReferences, type DocLinkedRefItem } from "../components/doc-references";
import { readingMinutes, tocFromBody, type TocEntry } from "../components/doc-outline";
import { DocShareDialog } from "../components/doc-share-dialog";
import { DocSplitPane } from "../components/doc-split-pane";
import { docTitleIndex, pageTitles } from "../components/doc-title-index";
import { DocToc } from "../components/doc-toc";
import { downloadPages } from "../components/doc-transfer";
import { DocToolbar } from "../components/doc-toolbar";
import {
  canMountDocWriter,
  deleteStaleCollabIndexedDb,
  DocWriter,
  type DocWriterChrome,
} from "../components/doc-writer";

const HEADING_SELECTOR =
  '[data-mega-block="h1"], [data-mega-block="h2"], [data-mega-block="h3"], .mega-doc-h1, .mega-doc-h2, .mega-doc-h3';

function megaErrorMessage(
  error: unknown,
  fallback: string,
  megaErrors: { badRequest: string; notFound: string; forbidden: string; conflict: string; internal: string },
): string {
  if (!(error instanceof MegaApiError)) return fallback;
  if (error.status === 403) return megaErrors.forbidden;
  if (error.status === 404) return megaErrors.notFound;
  if (error.status === 409) return megaErrors.conflict;
  if (error.status === 400) return megaErrors.badRequest;
  return megaErrors.internal;
}



type OutlineNode = { blockId?: string; children?: OutlineNode[]; text?: string };

function blockCrumbs(body: string, blockId: string): { blockId: string; label: string }[] {
  try {
    const parsed = JSON.parse(body) as { root?: OutlineNode };
    const visit = (node: OutlineNode, path: { blockId: string; label: string }[]): { blockId: string; label: string }[] | null => {
      const own = node.blockId ? [...path, { blockId: node.blockId, label: node.children?.filter((child) => !child.blockId).map((child) => child.text ?? "").join("").trim().slice(0, 32) || "…" }] : path;
      if (node.blockId === blockId) return own;
      for (const child of node.children ?? []) {
        const result = visit(child, own);
        if (result) return result;
      }
      return null;
    };
    return visit(parsed.root ?? {}, []) ?? [];
  } catch {
    return [];
  }
}

interface UnlinkedItem {
  kind: "doc" | "issue" | "cl";
  targetId: string;
  targetTitle: string;
}

function DocDetailContent() {
  const params = useParams<{ docId: string }>();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  // megaui-only (FS-92): unknown search is not the latest writable document.
  if (params === null || searchParams === null || pathname === null) return <DocNavigationPending />;
  return <ReadyDocDetailContent params={params} searchParams={searchParams} pathname={pathname} />;
}

function DocNavigationPending() {
  const { t } = useTranslation();
  return <main aria-busy="true" data-mega-docs="detail" style={{ background: MEGA_TOKENS.bg, height: "100%" }}>
    <WorkspaceLoading label={t.workspace.docDetail.loading} variant="page" />
  </main>;
}

function ReadyDocDetailContent({ params, searchParams, pathname }: {
  params: { docId: string };
  searchParams: NonNullable<ReturnType<typeof useSearchParams>>;
  pathname: string;
}) {
  const router = useRouter();
  const { locale, t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const detail = t.workspace.docDetail;
  const workspaceBase = `/${locale}/workspace`;
  const docId = decodeURIComponent(params?.docId ?? "");
  const [inline, setInline] = useState<InlineSource | null>(null);
  const [drawer, setDrawer] = useState<"toc" | "sidebar" | null>(null);
  const [roam, setRoam] = useState(false);
  const [short, setShort] = useState(false);
  useEffect(() => {
    try {
      setRoam(localStorage.getItem("megaui.roam.keys") === "1");
      setShort(localStorage.getItem("megaui.roam.short") === "1");
    } catch {
      /* private browsing */
    }
  }, []);
  const desk = useDocPanels(docId, session?.user?.id);
  useDocUpdates();
  const contextKey = `${pathname}?${searchParams.toString()}`;
  const currentContext = useRef<string | null>(null);
  useLayoutEffect(() => {
    currentContext.current = contextKey;
    return () => { currentContext.current = null; };
  }, [contextKey]);
  const assertCurrentContext = () => {
    if (currentContext.current !== contextKey) throw new Error("Navigation context is unavailable");
  };
  const hasVersionQuery = searchParams.has("v");
  const versionParam = searchParams.get("v");
  const versionNumber = versionParam ? Number(versionParam) : undefined;
  const [now] = useState(() => new Date().toISOString());
  const [toast, setToast] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentJsonDraft, setCommentJsonDraft] = useState<string | undefined>(undefined);
  const [writerChrome, setWriterChrome] = useState<DocWriterChrome | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [targets, setTargets] = useState(() => new Map<string, HTMLElement>());
  const mountTarget = useCallback((id: string, element: HTMLElement | null) => {
    setTargets((old) => {
      if ((old.get(id) ?? null) === element) return old;
      const next = new Map(old);
      if (element) next.set(id, element);
      else next.delete(id);
      return next;
    });
  }, []);
  const [liveBody, setLiveBody] = useState<string | null>(null);
  const toolsRef = useRef<import("@megaui/ui/content/editor").BlockTools | null>(null);
  const saveVersionRef = useRef<(() => Promise<void>) | null>(null);
  const articleRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInline(null);
    setLiveBody(null);
    setDeleteOpen(false);
  }, [docId, hasVersionQuery]);

  const docQuery = useQuery({
    queryKey: megaQueryKeys.doc(docId),
    queryFn: () => megaGet<Doc>(["docs", docId]),
    enabled: Boolean(docId),
    refetchOnWindowFocus:"always",
    refetchOnReconnect:"always",
    retry: (count, error) => !(error instanceof MegaApiError && error.status === 404) && count < 2,
  });

  useDocSession(!hasVersionQuery&&docQuery.isSuccess?docQuery.data:undefined);
  const backlinksQuery = useQuery({
    queryKey: megaQueryKeys.docBacklinks(docId),
    queryFn: () => megaGet<{ items: DocLinkedRefItem[] }>(["docs", docId, "backlinks"]),
    enabled: Boolean(docId) && docQuery.isSuccess,
  });

  const unlinkedQuery = useQuery({
    queryKey: megaQueryKeys.docUnlinked(docId),
    queryFn: () => megaGet<{ items: UnlinkedItem[] }>(["docs", docId, "unlinked"]),
    enabled: Boolean(docId) && docQuery.isSuccess,
  });

  const commentsQuery = useQuery({
    queryKey: megaQueryKeys.docComments(docId),
    queryFn: () => megaGet<DocComment[]>(["docs", docId, "comments"]),
    enabled: Boolean(docId) && docQuery.isSuccess,
  });

  useEffect(() => {
    if (!docQuery.isSuccess || currentContext.current !== contextKey) return;
    void megaPost(["docs", docId, "view"]).catch(() => undefined);
  }, [docId, docQuery.isSuccess]);

  useEffect(() => {
    if (!commentsQuery.isSuccess || typeof window === "undefined") return;
    const rawHash = window.location.hash.slice(1);
    if (!rawHash) return;
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawHash);
    } catch {
      decoded = rawHash;
    }
    const targetEl =
      document.getElementById(decoded) ??
      document.getElementById(decoded.replace(/^comment-/, ""));
    if (!(targetEl instanceof HTMLElement)) return;
    targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    targetEl.setAttribute("data-mega-highlighted", "true");
    const timer = window.setTimeout(() => {
      targetEl.removeAttribute("data-mega-highlighted");
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [commentsQuery.data, commentsQuery.isSuccess]);

  const snapshot = useMemo(() => {
    if (!docQuery.data || versionNumber == null || !Number.isFinite(versionNumber)) return undefined;
    return docQuery.data.versions.find((version) => version.version === versionNumber);
  }, [docQuery.data, versionNumber]);

  const readerBody = hasVersionQuery ? snapshot?.body : docQuery.data?.body;
  const titles = useQuery({
    ...docTitleIndex(session?.user?.id),
    enabled: !hasVersionQuery && Boolean(/"mega-(ref|embed)"/.test(liveBody??readerBody??"")),
    select: pageTitles,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const displayedTitles = useMemo(
    () =>
      !titles.isSuccess
        ? Object.assign(new Map<string, string>(), { complete: true })
        : short && titles.data
          ? Object.assign(
              new Map(
                [...titles.data].map(([id, title]) => [
                  id,
                  title.split("/").filter(Boolean).at(-1) ?? title,
                ]),
              ),
              { complete: true },
            )
          : titles.data,
    [short, titles.data, titles.isSuccess],
  );
  const linkedItems =
    backlinksQuery.isSuccess && Array.isArray(backlinksQuery.data?.items)
      ? backlinksQuery.data.items
      : undefined;
  const referenceCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of linkedItems ?? []) {
      if (item.targetBlockId) counts[item.targetBlockId] = (counts[item.targetBlockId] ?? 0) + 1;
    }
    return counts;
  }, [linkedItems]);
  const toc = useMemo(() => (readerBody ? tocFromBody(readerBody) : []), [readerBody]);
  const minutes = useMemo(() => (readerBody ? readingMinutes(readerBody) : 1), [readerBody]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || toc.length === 0) return;
    const onScroll = () => {
      const headings = [...(articleRef.current?.querySelectorAll<HTMLElement>(HEADING_SELECTOR) ?? [])];
      const boundary = scroller.getBoundingClientRect().top + scroller.clientHeight / 3;
      let current: number | null = toc[0]?.index ?? null;
      headings.forEach((heading, order) => {
        if (heading.getBoundingClientRect().top <= boundary) current = toc[order]?.index ?? current;
      });
      setActiveIndex(current);
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [toc]);

  const scrollToEntry = (entry: TocEntry) => {
    const headings = [...(articleRef.current?.querySelectorAll<HTMLElement>(HEADING_SELECTOR) ?? [])];
    const order = toc.findIndex((candidate) => candidate.index === entry.index);
    headings[order]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const starMutation = useMutation({
    mutationFn: () => {
      assertCurrentContext();
      return megaPost<Doc>(["docs", docId, "toggle-star"]);
    },
    onSuccess: (doc) => {
      queryClient.setQueryData(megaQueryKeys.doc(docId), doc);
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.docs() });
    },
  });

  const renameMutation = useMutation({
    mutationFn: (title: string) => {
      assertCurrentContext();
      return megaPost<Doc>(["docs", docId, "rename"], { title });
    },
    onSuccess: (next) => {
      announceDocChange();
      queryClient.setQueryData(megaQueryKeys.doc(docId), next);
      for (const key of megaMutationInvalidations.docRename(docId)) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      void queryClient.invalidateQueries({
        predicate: (query) => isMegaDocLinksQueryKey(query.queryKey),
      });
    },
  });

  const saveVersionMutation = useMutation({
    mutationFn: async () => {
      assertCurrentContext();
      if (!saveVersionRef.current) throw new Error("Editor is not ready");
      await saveVersionRef.current();
    },
    onSuccess: () => setToast({ tone: "success", message: detail.versionSaved }),
    onError: (error) => {
      const failure = detail.versionSaveFailed;
      setToast({ tone: "error", message: megaErrorMessage(error, failure, { ...t.errors.mega, internal: failure }) });
    },
  });

  const commentMutation = useMutation({
    mutationFn: (payload: string | { body: string; bodyJson?: string }) => {
      assertCurrentContext();
      return megaPost<DocComment>(["docs", docId, "comments"], typeof payload === "string" ? { body: payload } : payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.docComments(docId) });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.doc(docId) });
      setCommentDraft("");
      setCommentJsonDraft(undefined);
      setToast({ tone: "success", message: detail.comments.commentAdded });
    },
    onError: (error) => {
      setToast({
        tone: "error",
        message: megaErrorMessage(error, detail.comments.actionFailed, t.errors.mega),
      });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: async (origin: {
      body: string;
      docId: string;
      contextKey: string;
      pathname: string;
      versionNumber: number | undefined;
      expectedBotWriteEpoch: number;
      expectedBodyRevision?:number;
    }) => {
      if (currentContext.current !== origin.contextKey) throw new Error("Navigation context is unavailable");
      const doc = await megaPost<Doc>(["docs", origin.docId, "save"], {
        body: origin.body,
        summary: `Restored v${origin.versionNumber ?? ""}`,
        expectedBotWriteEpoch: origin.expectedBotWriteEpoch,
        ...(origin.expectedBodyRevision
          ? {
              restoreVersion: origin.versionNumber,
              expectedBodyRevision: origin.expectedBodyRevision,
            }
          : {}),
      });
      // React Query may replace pending mutation options on a later render.
      // Preserve the action's origin both before admission and after completion.
      return { doc, origin };
    },
    onSuccess: ({ doc, origin }) => {
      announceDocChange();
      queryClient.setQueryData(megaQueryKeys.doc(origin.docId), doc);
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.docs() });
      setToast({ tone: "success", message: detail.restoreSuccess });
      if (currentContext.current === origin.contextKey) router.replace(origin.pathname);
    },
    onError: (error, origin) => {
      if (error instanceof MegaApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: megaQueryKeys.doc(origin.docId) });
        setToast({ tone: "error", message: t.errors.mega.conflict });
        return;
      }
      const message =
        error instanceof MegaApiError && error.status === 403
          ? t.errors.mega.forbidden
          : detail.restoreFailed;
      setToast({ tone: "error", message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      assertCurrentContext();
      return megaPost<{
        deleted: boolean;
        unlinkedDocIds?: string[];
        unlinkedReferenceCount?: number;
      }>(["docs", docId, "delete"]);
    },
    onSuccess: (result) => {
      deleteStaleCollabIndexedDb(docId, docQuery.data?.botWriteEpoch ?? 1);
      queryClient.removeQueries({ queryKey: megaQueryKeys.doc(docId) });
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
      setDeleteOpen(false);
      router.push(`${workspaceBase}/docs`);
    },
    onError: (error) => {
      setDeleteOpen(false);
      setToast({
        tone: "error",
        message: megaErrorMessage(error, detail.toolbar.deleteDialog.deleteFailed, {
          ...t.errors.mega,
          internal: detail.toolbar.deleteDialog.deleteFailed,
        }),
      });
    },
  });

  const notFound =
    !docId ||
    (docQuery.isError && docQuery.error instanceof MegaApiError && docQuery.error.status === 404);

  if (notFound) {
    return (
      <main data-mega-docs="detail" style={{ background: MEGA_TOKENS.bg, height: "100%" }}>
        <div data-mega-docs="not-found" role="alert" style={{ padding: `calc(${MEGA_SPACING_TOKENS[8]} * 4)` }}>
          <h1 style={{ color: MEGA_TOKENS.text, fontSize: "calc(var(--mega-density-font-size) + 4px)", fontWeight: 700, margin: 0 }}>
            {detail.notFoundTitle}
          </h1>
          <p style={{ color: MEGA_TOKENS.muted }}>{detail.notFoundBody}</p>
          <Link href={`${workspaceBase}/docs`} style={{ color: MEGA_TOKENS.accent, textDecoration: "none" }}>
            {detail.backToDocs}
          </Link>
        </div>
      </main>
    );
  }

  if (docQuery.isPending) {
    return (
      <main aria-busy="true" data-mega-docs="detail" style={{ background: MEGA_TOKENS.bg, height: "100%" }}>
        <WorkspaceLoading label={detail.loading} variant="page" />
      </main>
    );
  }

  if (docQuery.isError) {
    return (
      <main data-mega-docs="detail" style={{ background: MEGA_TOKENS.bg, height: "100%" }}>
        <div role="alert" style={{ alignItems: "center", display: "flex", gap: MEGA_SPACING_TOKENS[8], padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
          <p style={{ color: MEGA_TOKENS.muted, margin: 0 }}>{detail.error}</p>
          <button data-mega-docs="retry" onClick={() => void docQuery.refetch()} type="button">
            {detail.retry}
          </button>
        </div>
      </main>
    );
  }

  if (hasVersionQuery && !snapshot?.body) return (
    <main role="alert" style={{ padding: 24 }}>
      <p>{t.workspace.docs.noSnapshot}</p>
      <button onClick={() => router.replace(workspaceBase + "/docs/" + encodeURIComponent(docId))}>
        {detail.backToLatest}
      </button>
    </main>
  );
  const doc = docQuery.data;
  const canWrite = Boolean(session?.user?.id) && doc.canEdit !== false;
  const canDelete =
    !hasVersionQuery &&
    Boolean(session?.user?.id) &&
    (doc.canDelete === true || (doc.canDelete === undefined && doc.author.id === session?.user?.id));
  const canWritePage = canWrite && canMountDocWriter(session?.user?.id, hasVersionQuery);
  const viewingSnapshot = hasVersionQuery && snapshot != null;
  const viewedDoc = snapshot?.body ? { ...doc, body: snapshot.body } : doc;
  const panelBody = canWritePage ? liveBody ?? doc.body : viewedDoc.body;

  const referenceBadges = (
    <DocReferenceBadges
      articleRef={articleRef}
      counts={referenceCounts}
      label={(count) => docCountLabel(t.workspace.docEdit.sidePanel.referenceCount, count)}
      onOpen={(blockId) => desk.open(docId,blockId,"references")}
    />
  );
  const editHref = `${workspaceBase}/docs/${encodeURIComponent(doc.id)}`;
  const close = (panel: Panel) => desk.replace(desk.panels.filter((p) => p !== panel));
  const change = (panel: Panel, next: Panel) =>
    desk.replace(desk.panels.map((p) => (p === panel ? next : p)));
  const raise = (panel: Panel) => desk.replace([panel, ...desk.panels.filter((p) => p !== panel)]);
  function localSidebar(panel: Panel, index: number) {
    const sidePanel = { blockId: panel.block!, kind: panel.kind };
    const panelSnapshot = extractBlockSubtreeJSON(panelBody, sidePanel.blockId);
    const panelSources = (linkedItems ?? []).filter(
      (item) => item.targetBlockId === sidePanel.blockId,
    );
    return (
      <div
        key={panelKey(panel)}
        style={{
          height: panel.collapsed ? "auto" : desk.panels.length > 1 ? "50%" : "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ display: "flex", gap: 8, padding: "4px 12px" }}>
          <button
            type="button"
            aria-expanded={!panel.collapsed}
            aria-label={
              panel.collapsed ? t.workspace.docs.expandPanel : t.workspace.docs.collapsePanel
            }
            onClick={() => change(panel, { ...panel, collapsed: !panel.collapsed })}
          >
            {panel.collapsed ? "▸" : "▾"}
          </button>
          {index > 0 && (
            <button
              type="button"
              aria-label={t.workspace.docs.raisePanel}
              onClick={() => raise(panel)}
            >
              ↑
            </button>
          )}
          {panel.collapsed && (
            <>
              <span>{blockCrumbs(panelBody, sidePanel.blockId).at(-1)?.label || doc.title}</span>
              <button
                type="button"
                aria-label={t.workspace.docEdit.sidePanel.close}
                onClick={() => close(panel)}
              >
                ×
              </button>
            </>
          )}
        </div>
        {!panel.collapsed && (
          <div style={{ flex: 1, minHeight: 0 }}>
            <BlockSidePanel
              collapseOnBlur={false}
              crumbs={blockCrumbs(panelBody, sidePanel.blockId)}
              labels={{
                ariaLabel: t.workspace.docEdit.sidePanel.ariaLabel,
                breadcrumbAriaLabel: t.workspace.docEdit.sidePanel.breadcrumbAriaLabel,
                close: t.workspace.docEdit.sidePanel.close,
                invalid: t.workspace.docEdit.sidePanel.invalid,
                pageCrumb: doc.title,
              }}
              onClose={() => close(panel)}
              onNavigate={(blockId) =>
                blockId ? change(panel, { ...panel, kind: "block", block: blockId }) : close(panel)
              }
              valid={Boolean(panelSnapshot)}
            >
              {sidePanel.kind === "block" && panelSnapshot ? (
                canWritePage ? (
                  <MirrorTarget block={sidePanel.blockId} owner={docId} mount={mountTarget} />
                ) : (
                  <MegaContentReader stateJSON={panelSnapshot} workspaceBase={workspaceBase} />
                )
              ) : null}
              {sidePanel.kind === "references" ? (
                <section data-mega-docs="block-reference-sources">
                  <h2 style={{ fontSize: 15, marginTop: 0 }}>
                    {detail.meta.backlinks.title} ({panelSources.length})
                  </h2>
                  {panelSources.length === 0 ? <p>{detail.meta.backlinks.empty}</p> : null}
                  {panelSources.map((item, index) => (
                    <p key={`${item.sourceType}:${item.sourceId}:${index}`}>
                      <Link
                        href={`${workspaceBase}${item.href.startsWith("/") ? item.href : `/${item.href}`}`}
                      >
                        {item.sourceTitle}
                      </Link>
                      {item.contextSummary ? (
                        <span style={{ display: "block" }}>{item.contextSummary}</span>
                      ) : null}
                    </p>
                  ))}
                </section>
              ) : null}
            </BlockSidePanel>
          </div>
        )}
      </div>
    );
  }
  function openPanel(id: string, block?: string) {
    if (inline?.id === id && id !== docId) setInline(null);
    desk.open(id, block);
  }
  const sidebar = desk.panels.length ? (
    <div style={{ height: "100%", overflow: "auto", background: MEGA_TOKENS.bg }}>
      {desk.panels.map((panel, index) =>
        panel.kind ? (
          localSidebar(panel, index)
        ) : (
          <PagePanel
            key={panel.id}
            panel={panel}
            user={session?.user?.id}
            onUpdate={(next) => change(panel, next)}
            onClose={() => close(panel)}
            onRaise={index ? () => raise(panel) : undefined}
          />
        ),
      )}
    </div>
  ) : undefined;
  return (
    <main
      onClickCapture={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || hasVersionQuery) return;
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>("a[href]");
        if (!link) return;
        // A plain click on an editable block reference opens its syntax field.
        if (!event.shiftKey && link.closest('[data-mega-content-chip="block-ref"]')) return;
        const url = new URL(link.href);
        if (url.origin !== location.origin || url.searchParams.has("v")) return;
        // Editor chips omit the locale, while workspace links include it.
        const path = url.pathname.startsWith("/workspace/docs/")
          ? "/" + locale + url.pathname
          : url.pathname;
        const prefix = workspaceBase + "/docs/";
        if (!path.startsWith(prefix)) return;
        const id = path.slice(prefix.length);
        if (!/^[\w-]+$/.test(id) || id === "graph") return;
        const block = url.searchParams.get("block") ?? undefined;
        if (id === docId && !block) return;
        if (!event.shiftKey && !desk.panels.length) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) openPanel(id, block);
        else router.push(desk.destination(path + url.search + url.hash, id));
      }}
      className={tools.document}
      data-drawer={drawer}
      onKeyDown={event=>{if(event.key==="Escape")setDrawer(null);}}
      data-roam-keys={roam}
      data-mega-docs={canWritePage ? "page-write" : "detail"}
      style={{ background: MEGA_TOKENS.bg, display: "flex", height: "100%", minHeight: 0 }}
    >
      <div className={tools.drawerBar}>
        <button
          type="button"
          aria-expanded={drawer === "toc"}
          onClick={() => setDrawer(drawer === "toc" ? null : "toc")}
        >
          {detail.toc.title}
        </button>
        {!sidebar && (
          <button
            type="button"
            aria-expanded={drawer === "sidebar"}
            onClick={() => setDrawer(drawer === "sidebar" ? null : "sidebar")}
          >
            {detail.meta.recentVersions}
          </button>
        )}
      </div>
      <DocToc
        activeIndex={activeIndex}
        entries={toc}
        labels={detail.toc}
        minutes={minutes}
        onSelect={entry=>{setDrawer(null);scrollToEntry(entry);}}
        versionCount={doc.versions.length}
      />

      <InlineEmbedContext.Provider value={canWritePage?{active:inline,change:setInline,unavailable:desk.panels.filter(p=>!p.kind).map(panel=>panel.id)}:null}>
      <DocReferenceTitles.Provider value={hasVersionQuery ? undefined : displayedTitles}>
        <DocSplitPane panel={sidebar} resizeLabel={t.workspace.docEdit.sidePanel.resize}>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", minHeight: 0, minWidth: 0 }}>
        {toast ? (
          <div
            data-mega-docs="toast"
            data-mega-toast={toast.tone}
            role="status"
            style={{
              background: toast.tone === "error" ? MEGA_TOKENS.danger : MEGA_TOKENS.success,
              color: MEGA_TOKENS.accentForeground,
              fontSize: "calc(var(--mega-density-font-size) - 1px)",
              padding: `${MEGA_SPACING_TOKENS[6]} calc(${MEGA_SPACING_TOKENS[8]} * 3)`,
            }}
          >
            {toast.message}
          </div>
        ) : null}

        <DocToolbar
          key={hasVersionQuery ? "snapshot" : doc.id}
          crumbTag={doc.tags[0]?.name}
          deleting={deleteMutation.isPending}
          docsHref={`${workspaceBase}/docs`}
          editHref={editHref}
          isStarred={doc.starred}
          labels={{
            breadcrumbDocs: detail.toolbar.breadcrumbDocs,
            deferredTooltip: detail.toolbar.deferredTooltip,
            delete: detail.toolbar.delete,
            edit: detail.toolbar.edit,
            exportDoc: detail.toolbar.exportDoc,
            history: detail.toolbar.history,
            rename: detail.toolbar.rename,
            renameAriaLabel: detail.toolbar.renameAriaLabel,
            renameCancel: detail.toolbar.renameCancel,
            renameSave: detail.toolbar.renameSave,
            share: detail.toolbar.share,
            starAriaLabel: detail.metaEditor.starAriaLabel,
            unstarAriaLabel: detail.metaEditor.unstarAriaLabel,
          }}
          onDelete={canDelete ? () => setDeleteOpen(true) : undefined}
          onRename={
            canWritePage
              ? async (title) => {
                  await renameMutation.mutateAsync(title);
                }
              : undefined
          }
          saveVersion={canWritePage && doc.canEdit === true ? {
            label: saveVersionMutation.isPending ? detail.savingVersion : t.workspace.docEdit.saveVersion,
            busy: saveVersionMutation.isPending,
            disabled: saveVersionMutation.isPending || !writerChrome?.canSaveVersion,
            onClick: () => saveVersionMutation.mutate(),
          } : undefined}
          onShare={() => setShareOpen(true)}
          onExport={()=>downloadPages([{id:doc.id,title:doc.title,body:panelBody}])}
          onStar={() => starMutation.mutate()}
          showEditEntry={!canWritePage && canWrite}
          starring={starMutation.isPending}
          title={doc.title}
          writerChrome={canWritePage ? writerChrome : null}
        />

        {!hasVersionQuery && (
          <div className={tools.bar} style={{ padding: 0 }}>
            <DocFinder onSave={canWritePage&&writerChrome?.canSaveVersion&&!saveVersionMutation.isPending?()=>saveVersionMutation.mutate():undefined}
              destination={desk.destination}
              currentTitle={doc.title}
              currentId={doc.id}
              onPanel={openPanel}
              roam={roam}
              short={short}
              setRoam={(value) => {
                setRoam(value);
                try {
                  localStorage.setItem("megaui.roam.keys", value ? "1" : "0");
                } catch {
                  /* session only */
                }
              }}
              setShort={(value) => {
                setShort(value);
                try {
                  localStorage.setItem("megaui.roam.short", value ? "1" : "0");
                } catch {
                  /* session only */
                }
              }}
            />
            {!!desk.panels.length && session?.user?.id && (
              <button type="button" onClick={desk.save}>
                {desk.saved ? t.workspace.docs.savedSet : t.workspace.docs.saveSet}
              </button>
            )}
            {desk.syncFailed&&<span role="alert">{docWorkspaceLabels[locale].syncFailed}</span>}
            {desk.available && (
              <button type="button" onClick={desk.restore}>
                {t.workspace.docs.restorePanels}
              </button>
            )}
          </div>
        )}
        {viewingSnapshot ? (
          <div
            data-mega-docs="snapshot-banner"
            role="status"
            style={{
              alignItems: "center",
              background: `color-mix(in srgb, ${MEGA_TOKENS.warning} 9%, transparent)`,
              borderBottom: `1px solid ${MEGA_TOKENS.border}`,
              display: "flex",
              flexWrap: "wrap",
              gap: MEGA_SPACING_TOKENS[8],
              padding: `${MEGA_SPACING_TOKENS[6]} calc(${MEGA_SPACING_TOKENS[8]} * 3)`,
            }}
          >
            <span style={{ color: MEGA_TOKENS.text, fontSize: "calc(var(--mega-density-font-size) - 1px)" }}>
              {detail.snapshotBanner.replace("{version}", String(versionNumber))}
            </span>
            <Link
              data-mega-docs="back-latest"
              href={pathname}
              style={{ color: MEGA_TOKENS.accent, fontWeight: 600, textDecoration: "none" }}
            >
              {detail.backToLatest}
            </Link>
            {canWrite && snapshot?.body ? (
              <button
                data-mega-docs="restore"
                disabled={restoreMutation.isPending}
                onClick={() => {
                  if (snapshot.body) {
                    restoreMutation.mutate({
                      body: snapshot.body,
                      docId,
                      contextKey,
                      pathname,
                      versionNumber,
                      expectedBotWriteEpoch: doc.botWriteEpoch ?? 1,
                      expectedBodyRevision:doc.bodyRevision,
                    });
                  }
                }}
                style={{
                  background: "transparent",
                  border: `1px solid ${MEGA_TOKENS.border}`,
                  borderRadius: `calc(${MEGA_RADIUS_TOKENS.md} * 1.75)`,
                  color: MEGA_TOKENS.text,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontSize: "calc(var(--mega-density-font-size) - 1px)",
                  padding: `${MEGA_SPACING_TOKENS[3]} ${MEGA_SPACING_TOKENS[8]}`,
                }}
                type="button"
              >
                {restoreMutation.isPending ? detail.restoringVersion : detail.restoreVersion}
              </button>
            ) : null}
          </div>
        ) : null}

        <div ref={scrollRef} style={{ background: MEGA_TOKENS.bg, flex: 1, minHeight: 0, overflow: "auto" }}>
          {canWritePage ? (
            <DocArticle
              articleRef={articleRef}
              doc={doc}
              labels={detail.article}
              locale={locale}
              now={now}
              referenceBadges={referenceBadges}
              variant="writer"
              workspaceBase={workspaceBase}
            >
              <DocWriter
                conflictMessage={t.workspace.docs.apiErrors.MEGA_CONFLICT}
                doc={doc}
                forbiddenError={t.errors.mega.forbidden}
                genericError={t.workspace.docs.error}
                labels={{
                  autoSaveHint: t.workspace.docEdit.autoSaveHint,
                  collabConnecting: t.workspace.docEdit.collabConnecting,
                  collabLive: t.workspace.docEdit.collabLive,
                  collabOffline: t.workspace.docEdit.collabOffline,
                  collabReadonly: t.workspace.docEdit.collabReadonly,
                  placeholder: t.workspace.docEdit.placeholder,
                  saved: t.workspace.docEdit.saved,
                  saving: t.workspace.docEdit.saving,
                }}
                sidebars={desk.panels.flatMap(panel=>{
                  const target=panel.kind==="block" && panel.block && targets.get(panel.block);
                  return target?[{target,blockId:panel.block!,onClose:()=>close(panel),onFocus:(block:string)=>change(panel,{...panel,block})}]:[];
                })}
                inline={inline?.id===doc.id?inline:null}
                onInlineClose={()=>setInline(null)}
                toolsRef={toolsRef}
                saveVersionRef={saveVersionRef}
                onChromeChange={setWriterChrome}
                onBodyChange={setLiveBody}
                onOpenBlock={(blockId) => desk.open(docId,blockId)}
                onToast={setToast}
              />
            </DocArticle>
          ) : (
            <DocArticle
              articleRef={articleRef}
              doc={viewedDoc}
              labels={detail.article}
              locale={locale}
              now={now}
              referenceBadges={referenceBadges}
              variant="reader"
              workspaceBase={workspaceBase}
            />
          )}
          {!hasVersionQuery && (
            <DocViews toolsRef={canWritePage?toolsRef:undefined}
              article={articleRef}
              titles={titles.isSuccess ? titles.data : undefined}
              doc={canWritePage && liveBody ? { ...doc, body: liveBody } : doc}
            />
          )}
          <DocReferences
            labels={{
              empty: detail.meta.backlinks.empty,
              title: detail.meta.backlinks.title,
              typeCl: detail.meta.backlinks.typeCl,
              typeDoc: detail.meta.backlinks.typeDoc,
              typeIssue: detail.meta.backlinks.typeIssue,
              typeOther: detail.meta.backlinks.typeOther,
              unlinkedEmpty: detail.meta.backlinks.unlinkedEmpty,
              unlinkedTitle: t.workspace.docs.outgoing,
              filter: t.workspace.docs.filterRefs,
              clear: t.workspace.docs.clearFilter,
            }}
            linked={linkedItems ?? []}
            linkedPending={backlinksQuery.isPending}
            loadingLabel={detail.loading}
            unlinked={Array.isArray(unlinkedQuery.data?.items) ? unlinkedQuery.data.items : []}
            unlinkedPending={unlinkedQuery.isPending}
            workspaceBase={workspaceBase}
          />
          {!hasVersionQuery && <DocMentions key={docId} id={docId} title={doc.title} write={canWritePage} signedIn={!!session?.user?.id}/>}
          <DocComments
            authorId={doc.author.id}
            comments={commentsQuery.data}
            draft={commentDraft}
            labels={detail.comments}
            loading={commentsQuery.isPending}
            loadingLabel={detail.loading}
            locale={locale}
            now={now}
            onDraftChange={setCommentDraft}
            onDraftJsonChange={setCommentJsonDraft}
            onSubmit={() => commentMutation.mutate({ body: commentDraft.trim(), bodyJson: commentJsonDraft })}
            showComposer={canWritePage}
            submitting={commentMutation.isPending}
          />
        </div>
      </div>

        </DocSplitPane>
      </DocReferenceTitles.Provider>
      {canWritePage && inline && inline.id!==doc.id && !desk.panels.some(panel=>panel.id===inline.id) &&
        createPortal(<InlineEmbedContext.Provider value={null}>
          <PagePanel key={inline.id} panel={{id:inline.id,block:inline.block}} user={session?.user?.id}
             onUpdate={next=>setInline(next.block?{...inline,block:next.block}:null)} onClose={()=>setInline(null)}/>
        </InlineEmbedContext.Provider>,inline.target)}
      </InlineEmbedContext.Provider>
      {sidebar ? null : <DocMetaSidebar
        activeVersion={snapshot?.version}
        doc={doc}
        labels={{
          botAttributionTitle: detail.meta.botAttributionTitle,
          botDelegatedBy: detail.meta.botDelegatedBy,
          botTagLabel: detail.meta.botTagLabel,
          collaborators: detail.meta.collaborators,
          linked: detail.meta.linked,
          none: detail.meta.none,
          recentVersions: detail.meta.recentVersions,
          roleAuthor: detail.meta.roleAuthor,
          roleEditor: detail.meta.roleEditor,
          tags: detail.meta.tags,
          versionAriaLabel: detail.versions.versionAriaLabel,
          versionLine: detail.versions.versionLine,
          savedVersion: detail.savedVersion,
          versionsTitle: detail.versions.title,
        }}
        locale={locale}
        now={now}
        pathname={pathname}
        workspaceBase={workspaceBase}
      />}

      {shareOpen ? (
        <DocShareDialog
          manageId={canDelete ? doc.id : undefined}
          collaborators={doc.collaborators}
          labels={detail.toolbar.shareDialog}
          onClose={() => setShareOpen(false)}
          onCopied={(ok) =>
            setToast({
              tone: ok ? "success" : "error",
              message: ok ? detail.toolbar.shareDialog.copied : detail.toolbar.shareDialog.copyFailed,
            })
          }
        />
      ) : null}

      {canDelete && deleteOpen ? (
        <DocDeleteDialog
          deleting={deleteMutation.isPending}
          docTitle={doc.title}
          labels={detail.toolbar.deleteDialog}
          onCancel={() => setDeleteOpen(false)}
          onConfirm={() => deleteMutation.mutate()}
          referenceCount={linkedItems?.length ?? 0}
        />
      ) : null}
    </main>
  );
}

export default function DocDetailPage() {
  return (
    <Suspense
      fallback={<DocNavigationPending />}
    >
      <DocDetailContent />
    </Suspense>
  );
}
