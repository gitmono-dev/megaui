// megaui-only (RO-01): writable outliner extracted from WA-13 /edit so the
// detail route owns MegaContentEditor. Save / conflict / collab ticket
// semantics are unchanged. Not a port of the REF-RO-02 /edit page (DEBT-RO-01).
"use client";

import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { Doc } from "@megaui/core";
import { buildDocContainerRoomName } from "@megaui/core";
import { MegaApiError, megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import {
  InlineEmbedContext,
  type InlineSource,
  DocumentEmptyStatePlugin,
  EditorMirrorPlugin,
  TrackBlockEdits,
  resolveCollabMode,
  resolveCollabPublicUrl,
  type CollabMode,
  type MegaDocCollabConfig,
} from "@megaui/ui/content/editor";

import { authClient } from "@/lib/auth-client";
import { selfDisplayName } from "@/lib/self-display-name";
import { announceDocChange } from "./doc-discovery";
import { bodyHasVisibleContent } from "./doc-outline";
import { DocRoamShortcuts } from "./doc-roam-shortcuts";

const MegaContentEditor = dynamic(
  () => import("@megaui/ui/content/editor").then((mod) => mod.MegaContentEditor),
  { ssr: false },
);

export type DocWriterSaveState = "idle" | "saving" | "saved" | "conflict" | "error";

export interface DocWriterChrome {
  collabLabel: string;
  collabMode: CollabMode;
  saveLabel: string;
  saveState: DocWriterSaveState;
  canSaveVersion: boolean;
}

type CollabTokenPayload = {
  token: string;
  userId: string;
  expiresAtMs: number;
};

export interface DocWriterLabels {
  autoSaveHint: string;
  collabConnecting: string;
  collabLive: string;
  collabOffline: string;
  collabReadonly: string;
  placeholder: string;
  saved: string;
  saving: string;
}

export interface DocWriterProps {
  toolsRef?: RefObject<import("@megaui/ui/content/editor").BlockTools | null>;
  inline?: InlineSource | null;
  onInlineClose?: () => void;
  panelFocus?: { blockId: string | null; onFocus: (id: string) => void; onExit: () => void };
  conflictMessage: string;
  doc: Doc;
  forbiddenError: string;
  genericError: string;
  labels: DocWriterLabels;
  saveVersionRef?: RefObject<(() => Promise<void>) | null>;
  sidebars?: NonNullable<DocWriterProps["sidebar"]>[];
  sidebar?: {
    target: HTMLElement;
    blockId: string;
    onClose: () => void;
    onFocus: (blockId: string) => void;
  };
  onChromeChange?(chrome: DocWriterChrome): void;
  onBodyChange?(body: string): void;
  onOpenBlock?(blockId: string): void;
  onToast: (toast: { tone: "success" | "error"; message: string }) => void;
}

/** ADR-RO-01.4: mount editor only when signed in and the URL has no `v`. */
export function canMountDocWriter(userId: string | undefined, hasVersionQuery: boolean): boolean {
  return Boolean(userId) && !hasVersionQuery;
}

function saveChipLabel(
  saveState: DocWriterSaveState,
  collabMode: CollabMode,
  collabSynced: boolean,
  labels: DocWriterLabels,
  conflictMessage: string,
): string {
  if (saveState === "conflict") return conflictMessage;
  if (collabMode === "collab") return collabSynced ? labels.collabLive : labels.collabConnecting;
  switch (saveState) {
    case "saving":
      return labels.saving;
    case "saved":
      return labels.saved;
    case "error":
    case "idle":
      return labels.autoSaveHint;
    default: {
      const _exhaustive: never = saveState;
      return _exhaustive;
    }
  }
}

/**
 * Best-effort cleanup of superseded epoch IndexedDB stores when a document
 * advances to a newer `botWriteEpoch` (BOT-41 / ADR-BOT-04).
 */
export function deleteStaleCollabIndexedDb(docId: string, staleEpoch: number): void {
  if (typeof indexedDB === "undefined" || typeof indexedDB.deleteDatabase !== "function") {
    return;
  }
  try {
    indexedDB.deleteDatabase(buildDocContainerRoomName(docId, staleEpoch));
  } catch {
    // Best-effort browser storage cleanup; never block editing on IDB errors.
  }
}

function collabChipLabel(
  collabMode: CollabMode,
  tokenPending: boolean,
  collabSynced: boolean,
  labels: DocWriterLabels,
): string {
  switch (collabMode) {
    case "collab":
      return collabSynced ? labels.collabLive : labels.collabConnecting;
    case "readonly":
      return tokenPending ? labels.collabConnecting : labels.collabReadonly;
    case "local":
      return labels.collabOffline;
    default: {
      const _exhaustive: never = collabMode;
      return _exhaustive;
    }
  }
}

export function DocWriter({
  toolsRef,
  conflictMessage,
  doc,
  forbiddenError,
  genericError,
  labels,
  onChromeChange,
  saveVersionRef,
  sidebar,
  sidebars,
  panelFocus,
  inline,
  onInlineClose,
  onBodyChange,
  onOpenBlock,
  onToast,
}: DocWriterProps) {
  const queryClient = useQueryClient();
  const docId = doc.id;
  const docEpoch = doc.botWriteEpoch ?? 1;
  const [mountedDocId, setMountedDocId] = useState(docId);
  const [mountedEpoch, setMountedEpoch] = useState(docEpoch);
  const [saveState, setSaveState] = useState<DocWriterSaveState>("idle");
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const [displacedDraft, setDisplacedDraft] = useState<string | null>(null);
  const [copiedDisplaced, setCopiedDisplaced] = useState(false);
  const localBlocks = useRef(new Set<string>());
  const pendingBodyRef = useRef<string | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const sessionBotWriteEpochRef = useRef<number>(docEpoch);
  const prevEpochRef = useRef<{ docId: string; epoch: number }>({ docId, epoch: docEpoch });
  const [collabFailed, setCollabFailed] = useState(false);
  const [collabSynced, setCollabSynced] = useState(false);
  const readStateRef = useRef<(() => string) | null>(null);
  const session = authClient.useSession();
  const collabPublicUrl = resolveCollabPublicUrl();
  const [isEditorEmpty, setIsEditorEmpty] = useState(() => !bodyHasVisibleContent(doc.body));
  const onEditorEmptyChange = useCallback((isEmpty: boolean) => {
    setIsEditorEmpty(isEmpty);
  }, []);

  // BOT-41: Synchronous render-time epoch transition guarantees the new epoch room
  // ALWAYS initializes strictly from server `doc.body` (never feeding old `draftBody`
  // into the new epoch) while preserving any displaced unsaved draft in a read-only banner.
  if (docId !== mountedDocId) {
    setMountedDocId(docId);
    setMountedEpoch(docEpoch);
    setDraftBody(null);
    setDisplacedDraft(null);
    setCopiedDisplaced(false);
    setSaveState("idle");
    setCollabFailed(false);
  } else if (docEpoch > mountedEpoch) {
    if (draftBody !== null) {
      setDisplacedDraft(draftBody);
      setCopiedDisplaced(false);
    }
    setDraftBody(null);
    setSaveState("idle");
    setCollabFailed(false);
    setMountedEpoch(docEpoch);
  }

  useEffect(() => {
    const prev = prevEpochRef.current;
    if (prev.docId !== docId) {
      pendingBodyRef.current = null;
      sessionBotWriteEpochRef.current = docEpoch;
    } else if (docEpoch > prev.epoch) {
      // Clear any pending queued body from the stale epoch and delete superseded IDB stores.
      if (pendingBodyRef.current !== null && draftBody === null) {
        setDisplacedDraft((existing) => existing ?? pendingBodyRef.current);
      }
      pendingBodyRef.current = null;
      sessionBotWriteEpochRef.current = docEpoch;
      for (let staleEpoch = prev.epoch; staleEpoch < docEpoch; staleEpoch += 1) {
        deleteStaleCollabIndexedDb(docId, staleEpoch);
      }
    }
    prevEpochRef.current = { docId, epoch: docEpoch };
  }, [docEpoch, docId, draftBody]);

  const effectiveInitialBody = docEpoch === mountedEpoch ? (draftBody ?? doc.body) : doc.body;
  const collabRoomName = buildDocContainerRoomName(docId, docEpoch);

  const collabTokenQuery = useQuery({
    queryKey: ["mega", "collab-token", docId],
    queryFn: () => megaGet<CollabTokenPayload>(["collab", "token"]),
    enabled: Boolean(docId && collabPublicUrl && !collabFailed),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const profilePrefsQuery = useQuery({
    queryKey: ["mega", "profile-prefs"],
    queryFn: () => megaGet<{ username?: string }>("profile-prefs"),
    enabled: Boolean(session.data?.user),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  // FSL-183: the presence username (seen by other collaborators) reads the own name only
  // through `selfDisplayName` (the Feishu projection `displayName`, else the session name); not trimmed.
  const selfName = selfDisplayName(session.data?.user);

  const collabConfig = useMemo<MegaDocCollabConfig | undefined>(() => {
    // Only terminal auth failure drops collab (not transient WS offline / soft disconnect).
    if (!collabPublicUrl || !docId || collabFailed) return undefined;
    return {
      url: collabPublicUrl,
      documentName: collabRoomName,
      token: collabTokenQuery.data?.token ?? null,
      userId: collabTokenQuery.data?.userId ?? session.data?.user?.id,
      username: selfName ?? profilePrefsQuery.data?.username ?? undefined,
      initialEditorStateJSON: effectiveInitialBody,
      onConnectionStatus: (status) => {
        setCollabSynced(status === "connected");
        if (status === "epoch-stale") {
          void queryClient.invalidateQueries({queryKey:megaQueryKeys.doc(docId)});
          const snapshot = readStateRef.current?.() ?? pendingBodyRef.current;
          if (snapshot) setDraftBody(snapshot);
          setSaveState("conflict");
          onToast({ tone: "error", message: conflictMessage });
          return;
        }
        if (status !== "auth-failed") return;
        void queryClient.invalidateQueries({queryKey:megaQueryKeys.doc(docId)});
        const snapshot = readStateRef.current?.();
        if (snapshot) setDraftBody(snapshot);
        setCollabFailed(true);
      },
    };
  }, [
    queryClient,
    collabFailed,
    collabPublicUrl,
    collabRoomName,
    collabTokenQuery.data?.token,
    collabTokenQuery.data?.userId,
    conflictMessage,
    docId,
    effectiveInitialBody,
    onToast,
    profilePrefsQuery.data?.username,
    selfName,
    session.data?.user?.id,
  ]);

  const collabMode = resolveCollabMode(collabConfig);

  // Only the explicit save gets a version. Later autosaves in the same queue update the live body.
  const flushSave = useCallback((summary?: string): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    const drain = async () => {
      while (pendingBodyRef.current !== null) {
        const body = pendingBodyRef.current;
        const editedBlocks = collabMode === "collab" ? [...localBlocks.current] : undefined;
        localBlocks.current.clear();
        pendingBodyRef.current = null;
        setSaveState("saving");
        try {
          const expectedBotWriteEpoch = sessionBotWriteEpochRef.current;
          const payload = { body, expectedBotWriteEpoch, summary, editedBlocks };
          summary = undefined;
          const saved = await megaPost<Doc>(["docs", docId, "save"], payload);
          void queryClient.invalidateQueries({ queryKey: megaQueryKeys.embedResolves() });
          void queryClient.invalidateQueries({ queryKey: ["mega", "links", "backlinks"] });
          void queryClient.invalidateQueries({ queryKey: megaQueryKeys.contentLinkGraph() });
          if (pendingBodyRef.current === null) {
            if (queryClient.getQueryData<Doc>(megaQueryKeys.doc(docId))?.body !== saved.body) {
              announceDocChange();
              window.dispatchEvent(new CustomEvent("megaui:source-saved", { detail: docId }));
            }
            queryClient.setQueryData(megaQueryKeys.doc(docId), saved);
            void queryClient.invalidateQueries({ queryKey: megaQueryKeys.docs() });
            setDraftBody(null);
            setSaveState("saved");
          }
        } catch (error) {
          editedBlocks?.forEach((id) => localBlocks.current.add(id));
          if (pendingBodyRef.current === null) pendingBodyRef.current = body;
          const conflict = error instanceof MegaApiError && error.status === 409;
          if (conflict || (error instanceof MegaApiError && error.status === 403))
            void queryClient.invalidateQueries({ queryKey: megaQueryKeys.doc(docId) });
          if (conflict) {
            setDraftBody(body);
          }
          setSaveState(conflict ? "conflict" : "error");
          onToast({ tone: "error", message: conflict ? conflictMessage
            : error instanceof MegaApiError && error.status === 403 ? forbiddenError : genericError });
          throw error;
        }
      }
    };
    inFlightRef.current = drain().finally(() => { inFlightRef.current = null; });
    return inFlightRef.current;
  }, [collabMode, conflictMessage, docId, forbiddenError, genericError, onToast, queryClient]);

  const canSaveVersion = collabMode !== "readonly" && (collabMode !== "collab" || collabSynced);
  useEffect(() => {
    if (!saveVersionRef) return;
    saveVersionRef.current = async () => {
      if (inFlightRef.current) await inFlightRef.current;
      if (!canSaveVersion || !readStateRef.current) throw new Error("Editor is not ready");
      pendingBodyRef.current = readStateRef.current();
      await flushSave("Saved version");
    };
    return () => { saveVersionRef.current = null; };
  }, [canSaveVersion, flushSave, saveVersionRef]);

  const onAutoSave = useCallback(
    (bodyJSON: string) => {
      if (collabMode === "readonly" || (collabMode === "collab" && !collabSynced)) return;
      if (collabMode === "local") setDraftBody(bodyJSON);
      onBodyChange?.(bodyJSON);
      pendingBodyRef.current = bodyJSON;
      void flushSave().catch(() => undefined);
    },
    [collabMode, collabSynced, flushSave, onBodyChange],
  );

  const saveLabel = saveChipLabel(saveState, collabMode, collabSynced, labels, conflictMessage);
  const collabLabel = collabChipLabel(collabMode, collabTokenQuery.isPending, collabSynced, labels);

  useEffect(() => {
    onChromeChange?.({
      canSaveVersion,
      collabLabel,
      collabMode,
      saveLabel,
      saveState,
    });
  }, [canSaveVersion, collabLabel, collabMode, onChromeChange, saveLabel, saveState]);

  return (
    <div
      data-mega-docs="editor"
      data-doc-owner={docId}
      data-mega-content="outliner"
      style={{
        background: "transparent",
        border: "none",
        margin: 0,
        minHeight: 240,
        padding: 0,
        position: "relative",
      }}
    >
      {displacedDraft !== null ? (
        <div
          role="region"
          aria-label={conflictMessage}
          data-mega-docs="displaced-draft-banner"
          style={{
            border: "1px solid var(--border, #d4d4d8)",
            borderRadius: 6,
            padding: "10px 12px",
            marginBottom: 12,
            background: "var(--muted, #f4f4f5)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 500 }}>{conflictMessage}</span>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                data-mega-docs="displaced-draft-copy"
                onClick={() => {
                  void navigator.clipboard?.writeText(displacedDraft).then(() => setCopiedDisplaced(true)).catch(() => undefined);
                }}
              >
                {copiedDisplaced ? labels.saved : "Copy"}
              </button>
              <button
                type="button"
                data-mega-docs="displaced-draft-dismiss"
                onClick={() => {
                  setDisplacedDraft(null);
                  setCopiedDisplaced(false);
                }}
              >
                ×
              </button>
            </div>
          </div>
          <textarea
            readOnly
            aria-readonly="true"
            data-mega-docs="displaced-draft-content"
            value={displacedDraft}
            rows={4}
            style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }}
          />
        </div>
      ) : null}
      {isEditorEmpty ? <div aria-hidden="true" data-mega-docs="empty-block-hint">{labels.placeholder}</div> : null}
      <MegaContentEditor
        collab={collabConfig}
        autoFocus={!panelFocus && isEditorEmpty}
        initialStateJSON={effectiveInitialBody}
        key={`${doc.id}-${collabMode}-e${docEpoch}`}
        onAutoSave={onAutoSave}
        onChange={onBodyChange}
        placeholder={labels.placeholder}
        preset="document"
        registerStateReader={(readStateJSON) => {
          readStateRef.current = readStateJSON;
        }}
      >
        <TrackBlockEdits ids={localBlocks} />
        <DocumentEmptyStatePlugin onEmptyChange={onEditorEmptyChange} />
        <DocRoamShortcuts
          toolsRef={toolsRef}
          sourceId={doc.id}
          focusOverride={panelFocus}
          onOpenBlock={onOpenBlock}
          onReferenceCreateError={() => onToast({ tone: "error", message: genericError })}
        />
        {inline && onInlineClose && collabMode!=="readonly" && <InlineEmbedContext.Provider value={null}>
          <EditorMirrorPlugin target={inline.target} placeholder={labels.placeholder}>
            <DocRoamShortcuts sourceId={docId} focusOverride={{blockId:inline.block,onFocus:onOpenBlock??onInlineClose,onExit:onInlineClose}}
             onReferenceCreateError={()=>onToast({tone:"error",message:genericError})}/>
          </EditorMirrorPlugin>
        </InlineEmbedContext.Provider>}
        {collabMode !== "readonly" && (sidebars??(sidebar?[sidebar]:[])).map(sidebar=>(
          <EditorMirrorPlugin key={sidebar.blockId} target={sidebar.target} placeholder={labels.placeholder}>
            <DocRoamShortcuts
              sourceId={docId}
              focusOverride={{ blockId: sidebar.blockId, onFocus: sidebar.onFocus, onExit: sidebar.onClose }}
              onOpenBlock={sidebar.onFocus}
              onReferenceCreateError={() => onToast({ tone: "error", message: genericError })}
            />
          </EditorMirrorPlugin>
        ))}
      </MegaContentEditor>
    </div>
  );
}
