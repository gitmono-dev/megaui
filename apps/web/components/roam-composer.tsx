"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type Ref } from "react";
import type { WorkspaceUserPresence } from "@megaui/core";
import {
  BlockCollapsePlugin,
  BlockReferenceSyntaxPlugin,
  DocumentEmptyStatePlugin,
  ImagePlugin,
  MegaContentEditor,
  QuickCommandsPlugin,
  TodoCheckboxPlugin,
  WikilinksPlugin,
  isLexicalStateEmpty,
  isValidMegaLexicalJson,
  lexicalJsonToMarkdown,
  markdownToLexicalJson,
  type BlockRefValue,
  type WikilinkCandidate,
} from "@megaui/ui/content/editor";
import { megaGet } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";

export interface RoamComposerPayload {
  markdown: string;
  lexicalJson: string;
  isEmpty: boolean;
}

export interface RoamComposerHandle {
  focus(): void;
  clear(): void;
  insertImage(src: string, alt: string): void;
  insertLink(label: string, url: string): void;
  readPayload(): RoamComposerPayload;
}

export interface RoamComposerProps {
  value: string;
  bodyJson?: string;
  onChange?(value: string): void;
  onChangePayload?(payload: RoamComposerPayload): void;
  onSend?(payload: RoamComposerPayload): void | Promise<void>;
  sendMode?: "enter" | "mod-enter";
  placeholder: string;
  disabled?: boolean;
  compact?: boolean;
  autoFocus?: boolean;
  minHeight?: number | string;
  composerRef?: Ref<RoamComposerHandle>;
  onUploadFiles?(files: FileList | File[]): void;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "data-mega-chat"?: string;
  "data-mega-issues"?: string;
  "data-mega-docs"?: string;
  "data-mega-cls"?: string;
  "data-mega-tags"?: string;
  "data-mega-settings"?: string;
}

const CANDIDATES_TTL_MS = 15_000;
let cachedCandidates: { expiresAt: number; items: readonly WikilinkCandidate[] } | null = null;
let inflightCandidates: Promise<readonly WikilinkCandidate[]> | null = null;

async function fetchMentionAndLinkCandidates(): Promise<readonly WikilinkCandidate[]> {
  const now = Date.now();
  if (cachedCandidates && cachedCandidates.expiresAt > now) {
    return cachedCandidates.items;
  }
  if (inflightCandidates) return inflightCandidates;

  inflightCandidates = (async () => {
    const [titleIndex, users] = await Promise.all([
      megaGet<readonly WikilinkCandidate[]>(["docs", "title-index"]).catch(() => [] as readonly WikilinkCandidate[]),
      megaGet<readonly WorkspaceUserPresence[]>(["users"]).catch(() => [] as readonly WorkspaceUserPresence[]),
    ]);
    const userEntries: WikilinkCandidate[] = [];
    const seenUserHandles = new Set<string>();

    for (const u of users) {
      const key = u.username.toLowerCase();
      if (seenUserHandles.has(key)) continue;
      seenUserHandles.add(key);
      userEntries.push({
        kind: "user",
        targetId: u.username,
        targetTitle: u.displayName || u.username,
        detail: `@${u.username}`,
      });
    }
    for (const entry of titleIndex) {
      if (entry.kind !== "user") continue;
      const key = (entry.targetId ?? entry.targetTitle).toLowerCase();
      if (seenUserHandles.has(key)) continue;
      seenUserHandles.add(key);
      userEntries.push(entry);
    }

    const nonUsers = titleIndex.filter((entry) => entry.kind !== "user");
    const items = [...userEntries, ...nonUsers];
    cachedCandidates = { expiresAt: Date.now() + CANDIDATES_TTL_MS, items };
    return items;
  })().finally(() => {
    inflightCandidates = null;
  });

  return inflightCandidates;
}

function rankCandidates(candidates: readonly WikilinkCandidate[], query: string): readonly WikilinkCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) return candidates;
  return candidates
    .filter((c) =>
      c.targetTitle.toLowerCase().includes(q) ||
      (c.targetId?.toLowerCase().includes(q) ?? false) ||
      (c.detail?.toLowerCase().includes(q) ?? false),
    )
    .sort((a, b) => {
      const aStarts = a.targetTitle.toLowerCase().startsWith(q) || (a.targetId?.toLowerCase().startsWith(q) ?? false);
      const bStarts = b.targetTitle.toLowerCase().startsWith(q) || (b.targetId?.toLowerCase().startsWith(q) ?? false);
      if (aStarts !== bStarts) return aStarts ? -1 : 1;
      return a.targetTitle.localeCompare(b.targetTitle);
    });
}

/**
 * Unified headless Roam Research composer used across Chat, Channel, Issue, CL, and Doc Comments.
 * Supports real-time outliner rendering, `@` mentions, `[[` wikilinks, `#` issues, `!` CLs, `/` commands.
 */
export function RoamComposer({
  value,
  bodyJson,
  onChange,
  onChangePayload,
  onSend,
  sendMode = "mod-enter",
  placeholder,
  disabled = false,
  compact = false,
  autoFocus = false,
  minHeight = 96,
  composerRef,
  onUploadFiles,
  id,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "data-mega-chat": dataMegaChat,
  "data-mega-issues": dataMegaIssues,
  "data-mega-docs": dataMegaDocs,
  "data-mega-cls": dataMegaCls,
  "data-mega-tags": dataMegaTags,
  "data-mega-settings": dataMegaSettings,
}: RoamComposerProps) {
  const { locale, t } = useTranslation();
  const workspaceBase = `/${locale}/workspace`;
  const [mounted, setMounted] = useState(false);
  const [instanceKey, setInstanceKey] = useState(0);
  const [syncedJson, setSyncedJson] = useState<string | null>(null);
  const [isEditorEmpty, setIsEditorEmpty] = useState(() => !value.trim() && !bodyJson);
  const clearRef = useRef<(() => void) | null>(null);
  const stateReaderRef = useRef<(() => string) | null>(null);
  const actionsRef = useRef<{
    focus(): void;
    insertImage(src: string, alt: string): void;
    insertLink(label: string, url: string): void;
  } | null>(null);
  const lastEmittedMarkdownRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onChangePayloadRef = useRef(onChangePayload);
  const onSendRef = useRef(onSend);
  onChangeRef.current = onChange;
  onChangePayloadRef.current = onChangePayload;
  onSendRef.current = onSend;

  useEffect(() => {
    setMounted(true);
  }, []);

  const initialStateJSON = useMemo(() => {
    if (syncedJson && isValidMegaLexicalJson(syncedJson)) return syncedJson;
    if (bodyJson && isValidMegaLexicalJson(bodyJson)) return bodyJson;
    if (isValidMegaLexicalJson(value)) return value;
    return markdownToLexicalJson(value);
  // Intentionally keyed on instanceKey so active Lexical edits are not reset on every keystroke.
  }, [instanceKey]);

  const clearEditor = useCallback(() => {
    lastEmittedMarkdownRef.current = "";
    clearRef.current?.();
    setIsEditorEmpty(true);
  }, []);

  useEffect(() => {
    if (value === lastEmittedMarkdownRef.current) return;
    if (!value && !bodyJson) {
      clearEditor();
      return;
    }
    const nextJson = bodyJson && isValidMegaLexicalJson(bodyJson)
      ? bodyJson
      : isValidMegaLexicalJson(value)
        ? value
        : markdownToLexicalJson(value);
    lastEmittedMarkdownRef.current = value;
    setSyncedJson(nextJson);
    setInstanceKey((prev) => prev + 1);
  }, [bodyJson, clearEditor, value]);

  useImperativeHandle(composerRef, () => ({
    focus: () => actionsRef.current?.focus(),
    clear: clearEditor,
    insertImage: (src: string, alt: string) => actionsRef.current?.insertImage(src, alt),
    insertLink: (label: string, url: string) => actionsRef.current?.insertLink(label, url),
    readPayload: () => {
      const lexicalJson = stateReaderRef.current?.() ?? initialStateJSON;
      return {
        markdown: lexicalJsonToMarkdown(lexicalJson),
        lexicalJson,
        isEmpty: isLexicalStateEmpty(lexicalJson),
      };
    },
  }), [clearEditor, initialStateJSON]);

  const handleLexicalChange = useCallback((nextJson: string) => {
    const markdown = lexicalJsonToMarkdown(nextJson);
    const isEmpty = isLexicalStateEmpty(nextJson);
    lastEmittedMarkdownRef.current = markdown;
    onChangeRef.current?.(markdown);
    onChangePayloadRef.current?.({ markdown, lexicalJson: nextJson, isEmpty });
  }, []);

  const handleSend = useCallback((nextJson: string) => {
    const isEmpty = isLexicalStateEmpty(nextJson);
    const markdown = lexicalJsonToMarkdown(nextJson);
    if (isEmpty && !markdown.trim()) return;
    void onSendRef.current?.({ markdown, lexicalJson: nextJson, isEmpty });
  }, []);

  const searchCandidates = useCallback(async (query: string) => {
    const all = await fetchMentionAndLinkCandidates();
    return rankCandidates(all, query);
  }, []);

  const uploadImage = useCallback(async (file: File): Promise<string> => {
    const form = new FormData();
    form.set("file", file);
    const response = await fetch("/api/upload?purpose=attachment", { method: "POST", body: form });
    if (!response.ok) throw new Error(`Image upload failed (${response.status})`);
    const result = await response.json() as { data?: { url?: string } };
    if (!result.data?.url) throw new Error("Image upload returned no URL");
    return result.data.url;
  }, []);

  const resolveBlockReference = useCallback(
    (blockId: string, docHint: string, exactDoc: boolean) =>
      megaGet<BlockRefValue>(["blocks", "resolve"], { block: blockId, doc: docHint, exact: String(exactDoc) }),
    [],
  );

  const contentEditableProps: Record<string, string | undefined> = {
    id,
    "aria-label": ariaLabel ?? placeholder,
    ...(ariaInvalid !== undefined ? { "aria-invalid": ariaInvalid ? "true" : "false" } : {}),
    ...(dataMegaChat ? { "data-mega-chat": dataMegaChat } : {}),
    ...(dataMegaIssues ? { "data-mega-issues": dataMegaIssues } : {}),
    ...(dataMegaDocs ? { "data-mega-docs": dataMegaDocs } : {}),
    ...(dataMegaCls ? { "data-mega-cls": dataMegaCls } : {}),
    ...(dataMegaTags ? { "data-mega-tags": dataMegaTags } : {}),
    ...(dataMegaSettings ? { "data-mega-settings": dataMegaSettings } : {}),
  };

  const handlePasteCapture = (event: ClipboardEvent<HTMLDivElement>) => {
    if (onUploadFiles && event.clipboardData.files.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      onUploadFiles(event.clipboardData.files);
    }
  };

  const handleDropCapture = (event: DragEvent<HTMLDivElement>) => {
    if (onUploadFiles && event.dataTransfer.files.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      onUploadFiles(event.dataTransfer.files);
    }
  };

  return (
    <div
      className="mega-doc-typography"
      data-mega-content="outliner"
      data-mega-content-compact={compact ? "true" : undefined}
      data-mega-content-headless="true"
      onDropCapture={handleDropCapture}
      onDragOver={onUploadFiles ? (event) => event.preventDefault() : undefined}
      onPasteCapture={handlePasteCapture}
      style={{ minWidth: 0, position: "relative" }}
    >
      {isEditorEmpty ? (
        <div aria-hidden="true" data-mega-docs="empty-block-hint">
          {placeholder}
        </div>
      ) : null}
      {mounted ? (
        <MegaContentEditor
          key={instanceKey}
          autoFocus={autoFocus}
          compact={compact}
          contentEditableProps={contentEditableProps}
          disabled={disabled}
          headless
          initialStateJSON={initialStateJSON}
          minHeight={minHeight}
          onChange={handleLexicalChange}
          onSend={onSend ? handleSend : undefined}
          placeholder={placeholder}
          preset="document"
          registerActions={(actions) => {
            actionsRef.current = actions;
          }}
          registerClear={(clear) => {
            clearRef.current = clear;
          }}
          registerStateReader={(reader) => {
            stateReaderRef.current = reader;
          }}
          sendMode={sendMode}
          workspaceBase={workspaceBase}
        >
          <DocumentEmptyStatePlugin onEmptyChange={setIsEditorEmpty} />
          <BlockCollapsePlugin labels={t.workspace.docEdit.blockCollapse} />
          <TodoCheckboxPlugin labels={t.workspace.docEdit.todoCheckbox} />
          <BlockReferenceSyntaxPlugin currentDocId="" resolve={resolveBlockReference} />
          <QuickCommandsPlugin
            labels={{
              ...t.workspace.docEdit.quickCommands,
              heading1: t.workspace.docEdit.slashMenu.heading1,
              heading2: t.workspace.docEdit.slashMenu.heading2,
              heading3: t.workspace.docEdit.slashMenu.heading3,
              quote: t.workspace.docEdit.slashMenu.quote,
              divider: t.workspace.docEdit.slashMenu.divider,
              code: t.workspace.docEdit.slashMenu.code,
            }}
          />
          <ImagePlugin labels={t.workspace.docEdit.images} onError={() => undefined} upload={uploadImage} />
          <WikilinksPlugin allowCreate={false} labels={t.workspace.docEdit.wikilinks} search={searchCandidates} />
        </MegaContentEditor>
      ) : (
        <div style={{ minHeight }} />
      )}
    </div>
  );
}
