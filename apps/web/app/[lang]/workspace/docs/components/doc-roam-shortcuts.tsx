// megaui-only (FIX-RO-03): Docs consumes the existing ACL-protected BFF
// contracts here; the reusable Lexical plugins remain transport-agnostic.
"use client";

import { docWorkspaceLabels } from "@megaui/i18n";
import { useBlockTools, type BlockTools } from "@megaui/ui/content/editor";
import { BlockActivity } from "./doc-activity";
import { useDesk } from "./doc-desk";
import {
  type ReactNode,
  useState,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { rankTitleIndexCandidates, type Doc } from "@megaui/core";

import {
  BlockCollapsePlugin,
  BlockContextMenuPlugin,
  BlockEmbedPastePlugin,
  BlockFocusPlugin,
  BlockRefsPlugin,
  BlockReferenceSyntaxPlugin,
  CompletedPageReferencesPlugin,
  EmbedsPlugin,
  ImagePlugin,
  QuickCommandsPlugin,
  TodoCheckboxPlugin,
  TableControlsPlugin,
  TemplatesPlugin,
  TrailingMediaBlockPlugin,
  WikilinksPlugin,
  type BlockRefCandidate,
  type BlockRefValue,
  type CompletedPageReference,
  type EmbedCandidate,
  type RoamEmbedTarget,
  type WikilinkCandidate,
} from "@megaui/ui/content/editor";
import { megaGet, megaPost } from "@megaui/ui/query";

import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import { docTitleIndex } from "./doc-title-index";

interface ResolveOrCreateDocResult {
  created: boolean;
  targetId: string;
}

interface WorkspaceDocBodyHit {
  blockId: string;
  kind: "doc";
  snippet: string;
  path?: string[];
  sourceId: string;
  title: string;
}

interface WorkspaceSearchResult {
  body: {
    docs: readonly WorkspaceDocBodyHit[];
  };
}

export interface DocRoamShortcutsProps {
  toolsRef?: RefObject<BlockTools | null>;
  readonly sourceId?: string;
  readonly onReferenceCreateError: (error: unknown) => void;
  readonly onOpenBlock?: (blockId: string) => void;
  readonly focusOverride?: {
    blockId: string | null;
    onFocus: (blockId: string) => void;
    onExit: () => void;
  };
}

function workspaceBaseFromPath(pathname: string): string {
  const docsPathStart = pathname.indexOf("/docs/");
  return docsPathStart === -1 ? "/workspace" : pathname.slice(0, docsPathStart);
}

function blockCandidateFromHit(hit: WorkspaceDocBodyHit): BlockRefCandidate {
  const label = hit.snippet || hit.title;
  const sourcePath = [hit.title, ...(hit.path ?? [])].join(" › ");
  return {
    detail: `${sourcePath} › ${label}`,
    label,
    sourcePath,
    targetBlockId: hit.blockId,
    targetDocId: hit.sourceId,
  };
}

/** Adds the four write-only Roam-style triggers to the document Lexical tree. */
export function DocRoamShortcuts(props: DocRoamShortcutsProps): ReactNode {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // megaui-only (FS-92): never infer a writable workspace from unknown navigation.
  if (pathname === null || searchParams === null) return null;
  return <ReadyDocRoamShortcuts {...props} pathname={pathname} searchParams={searchParams} />;
}

function ReadyDocRoamShortcuts({
  toolsRef,
  sourceId,
  onReferenceCreateError,
  onOpenBlock,
  focusOverride,
  pathname,
  searchParams,
}: DocRoamShortcutsProps & {
  pathname: string;
  searchParams: NonNullable<ReturnType<typeof useSearchParams>>;
}): ReactNode {
  const { t, locale } = useTranslation();
  const tools = useBlockTools();
  const [activity, setActivity] = useState("");
  const desk = useDesk();
  const l = docWorkspaceLabels[locale];
  useLayoutEffect(() => {
    if (!toolsRef) return;
    toolsRef.current = tools;
    return () => {
      toolsRef.current = null;
    };
  }, [tools, toolsRef]);
  const router = useRouter();
  const library=t.workspace.docs;
  const contextKey = `${pathname}?${searchParams.toString()}`;
  const currentContext = useRef<string | null>(null);
  useLayoutEffect(() => {
    currentContext.current = contextKey;
    return () => { currentContext.current = null; };
  }, [contextKey]);
  const queryClient = useQueryClient();
  const userId = authClient.useSession().data?.user?.id;
  const workspaceBase = workspaceBaseFromPath(pathname);
  const currentDocId = sourceId ?? decodeURIComponent(pathname.split("/docs/")[1] ?? "");
  const blockFocusId = searchParams.get("block");

  const loadTemplates=useCallback(()=>megaGet<Doc[]>("docs"),[]);
  const searchTitleIndex = useCallback(async (query: string): Promise<readonly WikilinkCandidate[]> => {
    const entries = await queryClient.fetchQuery(docTitleIndex(userId));
    return rankTitleIndexCandidates(entries, query);
  }, [queryClient, userId]);

  const createPage = useCallback(async (title: string): Promise<CompletedPageReference> => {
    if (currentContext.current !== contextKey) throw new Error("Navigation context is unavailable");
    const result = await megaPost<ResolveOrCreateDocResult>(["docs", "resolve-or-create"], { title });
    void queryClient.invalidateQueries({ queryKey: docTitleIndex(userId).queryKey });
    return { kind: "doc", targetId: result.targetId, targetTitle: title };
  }, [contextKey, queryClient, userId]);

  const searchBlocks = useCallback(async (query: string): Promise<readonly BlockRefCandidate[]> => {
    const result = await megaGet<WorkspaceSearchResult>(["search"], { q: query });
    return result.body.docs.map(blockCandidateFromHit);
  }, []);

  const resolveBlockReference = useCallback((blockId: string, docHint: string, exactDoc: boolean) =>
    megaGet<BlockRefValue>(["blocks", "resolve"], { block: blockId, doc: docHint, exact: String(exactDoc) }), []);

  const resolveEmbedSource = useCallback(async (target: RoamEmbedTarget) => {
    if (target.kind === "block") {
      const result = await resolveBlockReference(target.blockId, currentDocId, false);
      return result.status === "ok"
        ? { targetDocId: result.targetDocId, targetBlockId: target.blockId, label: result.label }
        : null;
    }
    const pages = await searchTitleIndex(target.title);
    const page = pages.find(candidate => candidate.kind === "doc" && candidate.targetId
      && candidate.targetTitle.toLocaleLowerCase() === target.title.toLocaleLowerCase());
    return page?.targetId ? { targetDocId: page.targetId, label: page.targetTitle } : null;
  }, [currentDocId, resolveBlockReference, searchTitleIndex]);

  const searchEmbeds = useCallback(async (query: string): Promise<readonly EmbedCandidate[]> => {
    const [pages, blocks] = await Promise.all([searchTitleIndex(query), searchBlocks(query)]);
    return [
      ...pages.flatMap((page): EmbedCandidate[] => page.kind === "doc" && page.targetId
        ? [{ kind: "page", targetDocId: page.targetId, label: page.targetTitle, detail: page.targetTitle }]
        : []),
      ...blocks.map((block): EmbedCandidate => ({
        kind: "block",
        targetDocId: block.targetDocId,
        targetBlockId: block.targetBlockId,
        label: block.label,
        detail: block.detail,
      })),
    ];
  }, [searchBlocks, searchTitleIndex]);

  const uploadImage = useCallback(async (file: File): Promise<string> => {
    if (currentContext.current !== contextKey) throw new Error("Navigation context is unavailable");
    const form = new FormData();
    form.set("file", file);
    const response = await fetch("/api/upload?purpose=attachment", { method: "POST", body: form });
    if (!response.ok) throw new Error(`Image upload failed (${response.status})`);
    const result = await response.json() as { data?: { url?: string } };
    if (!result.data?.url) throw new Error("Image upload returned no URL");
    return result.data.url;
  }, [contextKey]);

  const navigateToPage = useCallback(
    (targetId: string) => {
      if (currentContext.current !== contextKey) return;
      router.push(`${workspaceBase}/docs/${encodeURIComponent(targetId)}`);
    },
    [contextKey, router, workspaceBase],
  );

  const focusBlock = useCallback((blockId: string) => {
    if (currentContext.current !== contextKey) return;
    if (focusOverride) { focusOverride.onFocus(blockId); return; }
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("block", blockId);
    router.push(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }, [contextKey, focusOverride, pathname, router, searchParams]);

  const exitBlockFocus = useCallback(() => {
    if (currentContext.current !== contextKey) return;
    if (focusOverride) { focusOverride.onExit(); return; }
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("block");
    const query = nextParams.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [contextKey, focusOverride, pathname, router, searchParams]);

  return (
    <>
      <BlockFocusPlugin blockId={focusOverride ? focusOverride.blockId : blockFocusId} onExit={exitBlockFocus} />
      <TrailingMediaBlockPlugin />
      <TemplatesPlugin docId={currentDocId} label={library.insertTemplate} load={loadTemplates} />
      <BlockCollapsePlugin labels={t.workspace.docEdit.blockCollapse} />
      <TodoCheckboxPlugin labels={t.workspace.docEdit.todoCheckbox} />
      {activity && (
        <BlockActivity
          key={currentDocId + activity}
          tools={tools}
          doc={currentDocId}
          block={activity}
          close={() => setActivity("")}
        />
      )}
      {desk.mutation.isError && <span role="alert">{l.failed}</span>}
      {desk.mutation.isSuccess && <small role="status">{l.pinned}</small>}
      <BlockContextMenuPlugin
        extraActions={[
          { label: l.activity, run: setActivity },
          { label: l.pin, run: (block) => desk.pin(currentDocId, block) },
        ]}
        onExitFocus={exitBlockFocus}
        focusedBlock={focusOverride ? focusOverride.blockId : blockFocusId}
        labels={t.workspace.docEdit.blockContextMenu}
        onFocusBlock={focusBlock}
        onOpenInSidebar={onOpenBlock}
        sourceDocId={currentDocId}
      />
      <BlockEmbedPastePlugin currentDocId={currentDocId} resolve={resolveEmbedSource} />
      <BlockReferenceSyntaxPlugin currentDocId={currentDocId} resolve={resolveBlockReference} />
      <QuickCommandsPlugin
        labels={{
          ...t.workspace.docEdit.quickCommands,
          extended: {
            math: library.math,
            pomo: library.pomo,
            "word-count": library.wordCount,
            "character-count": library.characterCount,
            callout: library.callout,
            steps: l.steps,
            timeline: l.timeline,
            whiteboard: l.board,
            mermaid: "Mermaid",
            kanban: library.columns,
            diagram: library.diagram,
            tomorrow: library.insertTomorrow,
            yesterday: library.insertYesterday,
            date: library.insertDate,
            time: library.insertTime,
            embed: library.insertEmbed,
            alias: library.insertAlias,
            query: library.insertQuery,
            calc: library.insertCalc,
            timer: library.insertTimer,
            template: library.insertTemplate,
          },
          heading1: t.workspace.docEdit.slashMenu.heading1,
          heading2: t.workspace.docEdit.slashMenu.heading2,
          heading3: t.workspace.docEdit.slashMenu.heading3,
          quote: t.workspace.docEdit.slashMenu.quote,
          divider: t.workspace.docEdit.slashMenu.divider,
          code: t.workspace.docEdit.slashMenu.code,
          codeInline: t.workspace.docEdit.slashMenu.codeInline,
          codeMarkdown: t.workspace.docEdit.slashMenu.codeMarkdown,
        }}
      />
      <ImagePlugin
        labels={{
          ...t.workspace.docEdit.images,
          retry: library.retryUpload,
          tooLarge: library.imageTooLarge,
        }}
        onError={onReferenceCreateError}
        upload={uploadImage}
      />
      <TableControlsPlugin labels={t.workspace.docEdit.tableControls} />
      <WikilinksPlugin
        createPage={createPage}
        labels={t.workspace.docEdit.wikilinks}
        search={searchTitleIndex}
      />
      <BlockRefsPlugin
        sourceId={currentDocId}
        labels={{ ...t.workspace.docEdit.blockRefs, create: library.createBlock }}
        search={searchBlocks}
      />
      <EmbedsPlugin labels={t.workspace.docEdit.embeds} search={searchEmbeds} />
      <CompletedPageReferencesPlugin createPage={createPage} onCreateError={onReferenceCreateError} onNavigate={navigateToPage} />
    </>
  );
}
