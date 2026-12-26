/**
 * megaui:libs/react-shared/components/mega/content/editor.tsx@0ff3a9d
 *
 * Ported with reductions to fit this card's write set (`packages/ui/src/content/editor/**`)
 * and reference source (`content/{editor*,plugins/**,preset*,commands*}` +
 * `collab/**` — not the sibling `content/{block-hover-*,zoom.ts,embed-context.tsx,
 * embed-live.tsx,embed-renderer.tsx,block-side-panel.tsx,use-block-deep-link.ts,reader.tsx}`
 * files, which are UI-07 reader / later-card concerns):
 * - Dropped: slash menu, block hover menu, zoom, block-interaction, focus-block-awareness,
 *   Shiki code highlighting theme wiring (`code-view`/`doc-editor` theme files are outside
 *   this card's copy paths). `BlockStructurePlugin` (Tab/Enter/Backspace/⌥↑↓ + invariants)
 *   is kept — without it, Lexical's default RichText paragraph-splitting on Enter would
 *   try to insert an unregistered `ParagraphNode` into the mega block tree.
 * - `isSafeHref` inlined (upstream imports `@libs/validators/safe-href`, a different repo's
 *   package not in this workspace): rejects `javascript:`/`data:` schemes, same intent.
 * - AC2/AC4 fail-closed collab gating: upstream's `collabEnabled` only ever meant "all three
 *   of url/token/documentName present"; this port routes through `resolveCollabMode` so a
 *   configured `collab.url` with a missing token goes **read-only** (not silently editable
 *   local mode — see `plugins/collab.tsx` header) while an unset `collab.url` stays plain
 *   local/editable (autosave + HistoryPlugin, matching upstream's fallback exactly).
 */
"use client";

import * as React from "react";
import { useEffect, useMemo, useRef } from "react";
import { $createLinkNode } from "@lexical/link";
import {
  COLLABORATION_TAG,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_NORMAL,
  KEY_ENTER_COMMAND,
} from "lexical";
import { $createMegaBlock, $isMegaBlockNode, generateBlockId } from "@megaui/content";
import { LexicalComposer, type InitialConfigType } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { autoLinkEmailMatcher, autoLinkUrlMatcher } from "@lexical/link";
import { TablePlugin } from "@lexical/react/LexicalTablePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { getContentPresetConfig, type ContentPreset } from "./preset";
import { BlockStructurePlugin, MegaBlockSplitMode } from "./plugins/block-structure";
import { CodeSurfacePlugin } from "./plugins/code-surface";
import { $megaCodeBlockFromNode, CodeBlockKeyPlugin, DocumentAutoLinkPlugin } from "./plugins/code-block";
import { InlineFormatPlugin } from "./plugins/inline-format";
import { OutlineTools } from "./plugins/outline-tools";
import { OutlinePastePlugin } from "./plugins/outline-paste";
import { RoamSyntaxPlugin } from "./plugins/roam-syntax";
import { RoamTableRenderer } from "./plugins/roam-table-renderer";
import { TagReferencesPlugin } from "../tag-references";
import { EditorRefNode, EditorWorkspaceBaseContext } from "./nodes";
import { $selectFollowingMegaBlock } from "./commands";
import { $createEditorImageNode } from "./image-node";
import { OrderedListIndexPlugin } from "./ordered-list";
import { WikilinksPlugin, type WikilinkCandidate, type WikilinksPluginLabels } from "./plugins/wikilinks";
import { BlockRefsPlugin, type BlockRefCandidate, type BlockRefsPluginLabels } from "./plugins/block-refs";
import { EmbedsPlugin, type EmbedCandidate, type EmbedsPluginLabels } from "./plugins/embeds";
import { MegaDocCollabPlugin, MegaDocCollabRoot, resolveCollabMode, type MegaDocCollabConfig } from "./plugins/collab";

const AUTOSAVE_DEBOUNCE_MS = 2_000;
// Re-registering AutoLink's transforms dirties the document and restores its
// selection. Keep this stable when a sibling field (e.g. comments) rerenders.
const DOCUMENT_AUTO_LINK_MATCHERS = [autoLinkUrlMatcher, autoLinkEmailMatcher];
/** Rejects `javascript:`/`data:`/etc. schemes; allows relative, `https:`, `mailto:`, … */
const UNSAFE_HREF_SCHEME = /^\s*(javascript|data|vbscript):/i;

function isSafeHref(url: string): boolean {
  return !UNSAFE_HREF_SCHEME.test(url);
}

function MegaContentEditable({
  collabSeed,
  contentEditableProps,
  editable,
  minHeight = 240,
  onAutoSave,
  placeholder,
}: {
  collabSeed?: string;
  contentEditableProps?: Record<string, string | undefined>;
  editable: boolean;
  minHeight?: number | string;
  onAutoSave?: (bodyJSON: string) => void;
  placeholder: string;
}) {
  const [editor] = useLexicalComposerContext();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onAutoSaveRef = useRef(onAutoSave);
  onAutoSaveRef.current = onAutoSave;
  const initialSeed = useRef(collabSeed);
  const baseline = useRef<string | undefined>(undefined);
  const saveChanged = () => {
    const body = JSON.stringify(editor.getEditorState().toJSON());
    if (body === baseline.current || !onAutoSaveRef.current) return;
    onAutoSaveRef.current(body);
    baseline.current = body;
  };
  const scheduleSave = () => {
    if (!onAutoSaveRef.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      try {
        saveChanged();
      } catch {
        // Container-level readers (e.g. issue body) fall back to DOM text when export fails.
      }
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  useEffect(() => {
    editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!onAutoSaveRef.current) return undefined;
    // Collaboration starts with an empty editor. Compare against the canonical
    // seed so that initial hydration (including legacy field removal) is not an edit.
    const seed = initialSeed.current;
    let initial = editor.getEditorState();
    if (seed) {
      try {
        initial = editor.parseEditorState(seed);
      } catch {
        // A legacy empty root may lack a node type. Leave bootstrap to the provider.
      }
    }
    baseline.current = JSON.stringify(initial.toJSON());
    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
      // The originating writer persists remote edits with their own identity.
      if (tags.has(COLLABORATION_TAG)) return;
      if (dirtyElements.size || dirtyLeaves.size) scheduleSave();
    });
  }, [editor]);

  useEffect(() => {
    // A full navigation fires pagehide without unmounting the React tree.
    const flush = () => {
      if (timer.current === undefined) return;
      clearTimeout(timer.current);
      timer.current = undefined;
      try {
        saveChanged();
      } catch {
        // Ignore export failures on teardown.
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [editor]);

  return (
    <div onInputCapture={scheduleSave}>
      <ContentEditable
        {...contentEditableProps}
        aria-label={contentEditableProps?.["aria-label"] ?? placeholder}
        aria-readonly={!editable}
        className="mega-doc-edit-surface"
        data-mega-content="content-editable"
        style={{ minHeight }}
      />
    </div>
  );
}

function EditorStateReaderPlugin({ register }: { register?: (readStateJSON: () => string) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    register?.(() => JSON.stringify(editor.getEditorState().toJSON()));
  }, [editor, register]);
  return null;
}

function EditorChangePlugin({ onChange }: { onChange: (body: string) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
    if (dirtyElements.size || dirtyLeaves.size) onChange(JSON.stringify(editorState.toJSON()));
  }), [editor, onChange]);
  return null;
}

/** ADR-CE-07: sends on Enter (chat/channel) or Cmd/Ctrl+Enter depending on sendMode. */
function ChatSendPlugin({
  onSend,
  sendMode = "mod-enter",
}: {
  onSend: (bodyJSON: string) => void;
  sendMode?: "enter" | "mod-enter";
}) {
  const [editor] = useLexicalComposerContext();
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  useEffect(() => {
    const priority = sendMode === "enter" ? COMMAND_PRIORITY_NORMAL : COMMAND_PRIORITY_HIGH;
    return editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        if (event?.isComposing) return false;
        if (sendMode === "enter") {
          if (event?.shiftKey || event?.ctrlKey || event?.metaKey || event?.altKey) {
            return false;
          }
          if (typeof document !== "undefined" && document.querySelector('[data-mega-typeahead="open"]')) {
            return false;
          }
          const inCodeBlock = editor.getEditorState().read(() => {
            const selection = $getSelection();
            return $isRangeSelection(selection) && $megaCodeBlockFromNode(selection.anchor.getNode()) !== null;
          });
          if (inCodeBlock) return false;
          event?.preventDefault();
          onSendRef.current(JSON.stringify(editor.getEditorState().toJSON()));
          return true;
        }
        if (!event?.metaKey && !event?.ctrlKey) {
          return false;
        }
        event.preventDefault();
        onSendRef.current(JSON.stringify(editor.getEditorState().toJSON()));
        return true;
      },
      priority,
    );
  }, [editor, sendMode]);
  return null;
}

function EditorClearPlugin({ register }: { register?: (clear: () => void) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    register?.(() => {
      editor.update(() => {
        const root = $getRoot();
        root.clear();
        const block = $createMegaBlock("text", generateBlockId());
        root.append(block);
        block.selectStart();
      });
    });
  }, [editor, register]);
  return null;
}

function EditorActionsPlugin({
  registerActions,
}: {
  registerActions?: (actions: {
    focus(): void;
    insertImage(src: string, alt: string): void;
    insertLink(label: string, url: string): void;
  }) => void;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    registerActions?.({
      focus: () => editor.focus(),
      insertImage: (src: string, alt: string) => {
        editor.update(() => {
          const root = $getRoot();
          const selection = $getSelection();
          let targetBlock = $isRangeSelection(selection)
            ? selection.anchor.getNode()
            : root.getLastChild();
          while (targetBlock && !$isMegaBlockNode(targetBlock)) {
            targetBlock = targetBlock.getParent();
          }
          const block = $isMegaBlockNode(targetBlock) ? targetBlock : $createMegaBlock("text", generateBlockId());
          if (!block.isAttached()) root.append(block);
          block.append($createEditorImageNode({ src, alt }));
          $selectFollowingMegaBlock(block);
        });
      },
      insertLink: (label: string, url: string) => {
        editor.update(() => {
          const root = $getRoot();
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            const link = $createLinkNode(url);
            link.append($createTextNode(label));
            selection.insertNodes([link, $createTextNode(" ")]);
            return;
          }
          const last = root.getLastChild();
          const block = $isMegaBlockNode(last) ? last : $createMegaBlock("text", generateBlockId());
          if (!block.isAttached()) root.append(block);
          const link = $createLinkNode(url);
          link.append($createTextNode(label));
          block.append(link);
          block.selectEnd();
        });
      },
    });
  }, [editor, registerActions]);
  return null;
}

function EditorAutoFocusPlugin({ autoFocus }: { autoFocus?: boolean }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (autoFocus && document.activeElement===document.body) editor.focus();
  }, [autoFocus, editor]);
  return null;
}

/**
 * Pulse typing on Lexical updates (matches upstream's collection-awareness idle clear of 5s).
 */
function TypingActivityPlugin({ onTypingChange }: { onTypingChange: (typing: boolean) => void }): null {
  const [editor] = useLexicalComposerContext();
  const onTypingChangeRef = useRef(onTypingChange);
  onTypingChangeRef.current = onTypingChange;

  useEffect(() => {
    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
      if (tags.has("historic") || (dirtyElements.size === 0 && dirtyLeaves.size === 0)) return;
      onTypingChangeRef.current(true);
    });
  }, [editor]);

  return null;
}

export interface MegaContentEditorProps {
  preset: ContentPreset;
  initialStateJSON: string;
  placeholder: string;
  onAutoSave?: (bodyJSON: string) => void;
  /** Immediate document changes; persistence still uses the debounced callback. */
  onChange?: (bodyJSON: string) => void;
  /** A mirrored view delegates undo/redo to its owning editor. */
  history?: boolean;
  /** Exposes a stable state reader for container-level input orchestration. */
  registerStateReader?: (readStateJSON: () => string) => void;
  /** Exposes a helper to reset the editor to a clean starter block. */
  registerClear?: (clear: () => void) => void;
  /** Exposes focus / insertImage / insertLink actions without requiring caller Lexical imports. */
  registerActions?: (actions: {
    focus(): void;
    insertImage(src: string, alt: string): void;
    insertLink(label: string, url: string): void;
  }) => void;
  onSend?: (bodyJSON: string) => void;
  /** Enter behavior when `onSend` is provided (`mod-enter` default; `enter` sends on Enter and Shift+Enter splits). */
  sendMode?: "enter" | "mod-enter";
  /** Renders without full-document padding; pairs with `[data-mega-content="outliner"]`. */
  headless?: boolean;
  /** Compact inline bullet spacing for chat/comment composers. */
  compact?: boolean;
  /** Explicit minHeight for ContentEditable (default 240). */
  minHeight?: number | string;
  /** Disables editing even in local mode. */
  disabled?: boolean;
  /** Focus editor on mount. */
  autoFocus?: boolean;
  /** Workspace URL prefix for @user / [[doc]] / #issue / !cl reference chips. */
  workspaceBase?: string;
  /** Extra DOM attributes (e.g. `id`, `data-mega-chat`, `aria-label`) forwarded to ContentEditable. */
  contentEditableProps?: Record<string, string | undefined>;
  /**
   * When set, resolved via `resolveCollabMode`: `url` unset → local/editable (AC4); `url`
   * set but `token`/`documentName` missing → read-only, fail-closed (AC2); all three
   * present → live Hocuspocus collaboration (autosave + HistoryPlugin are skipped —
   * CollaborationPlugin owns editor state per Lexical's docs).
   */
  collab?: MegaDocCollabConfig;
  /** Pulse collection-room typing awareness on content updates. */
  onTypingChange?: (typing: boolean) => void;
  /** `[[` wikilink typeahead. */
  wikilinks?: {
    labels: WikilinksPluginLabels;
    search(query: string): Promise<readonly WikilinkCandidate[]>;
    allowCreate?: boolean;
  };
  /** `((` block-ref typeahead. */
  blockRefs?: {
    labels: BlockRefsPluginLabels;
    search(query: string): Promise<readonly BlockRefCandidate[]>;
  };
  /** `{{` embed typeahead (document preset). */
  embeds?: {
    labels: EmbedsPluginLabels;
    search(query: string): Promise<readonly EmbedCandidate[]>;
  };
  children?: React.ReactNode;
}

/** CE-32: preset-driven block-tree editor. */
export function MegaContentEditor({
  autoFocus,
  children,
  collab,
  compact,
  contentEditableProps,
  disabled,
  headless,
  initialStateJSON,
  minHeight,
  onAutoSave,
  onChange,
  history = true,
  onTypingChange,
  registerActions,
  registerClear,
  registerStateReader,
  onSend,
  placeholder,
  preset,
  sendMode,
  wikilinks,
  blockRefs,
  embeds,
  workspaceBase,
}: MegaContentEditorProps) {
  const config = useMemo(() => getContentPresetConfig(preset), [preset]);
  const collabMode = useMemo(() => resolveCollabMode(collab), [collab]);
  const collabActive = collabMode === "collab";
  const readOnly = collabMode === "readonly" || Boolean(disabled);

  const initialConfig = useMemo<InitialConfigType>(
    () => ({
      // CollaborationPlugin owns editor state when collab is on (Lexical docs requirement).
      editorState: collabActive ? null : initialStateJSON,
      editable: !readOnly,
      namespace: `mega-content-editor-${preset}`,
      nodes: config.nodes,
      onError: (error: Error) => {
        throw error;
      },
      theme: {
        text: {
          bold: "mega-inline-bold",
          highlight: "mega-inline-highlight",
          code: "mega-inline-code",
          italic: "mega-inline-italic",
          strikethrough: "mega-inline-strikethrough",
        },
      },
    }),
    [collabActive, config.nodes, initialStateJSON, preset, readOnly],
  );

  const editorTree = (
    <EditorWorkspaceBaseContext.Provider value={workspaceBase ?? "/workspace"}>
    <LexicalComposer key={`mega-content-editor-${preset}-${collabMode}-${collabActive ? collab?.documentName : ""}`} initialConfig={initialConfig}>
      <div
        className="mega-doc-typography"
        data-mega-content="editor"
        data-mega-content-collab-mode={collabMode}
        data-mega-content-compact={compact ? "true" : undefined}
        data-mega-content-headless={headless ? "true" : undefined}
        data-mega-content-preset={preset}
      >
        <RichTextPlugin
          contentEditable={
            <MegaContentEditable
              collabSeed={collabActive ? collab?.initialEditorStateJSON ?? initialStateJSON : undefined}
              contentEditableProps={contentEditableProps}
              editable={!readOnly}
              minHeight={minHeight}
              onAutoSave={readOnly ? undefined : onAutoSave}
              placeholder={placeholder}
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
          placeholder={headless ? null : <div aria-hidden="true">{placeholder}</div>}
        />
        {collabActive || readOnly || !history ? null : <HistoryPlugin />}
        <TagReferencesPlugin nodeClass={EditorRefNode} />
        {collabActive && collab ? (
          <MegaDocCollabPlugin
            config={{
              ...collab,
              initialEditorStateJSON: collab.initialEditorStateJSON ?? initialStateJSON,
            }}
          />
        ) : null}
        {onTypingChange && !readOnly ? <TypingActivityPlugin onTypingChange={onTypingChange} /> : null}
        {config.features.links ? <LinkPlugin validateUrl={isSafeHref} /> : null}
        {preset === "document" ? <DocumentAutoLinkPlugin matchers={DOCUMENT_AUTO_LINK_MATCHERS} /> : null}
        {config.features.tableBlocks ? <TablePlugin hasCellMerge={false} /> : null}
        <MegaBlockSplitMode legacy={preset === "comment" || preset === "chat"} orderedListInput={preset === "document"} protectCodeSpace={preset === "document"}>
        {config.features.blockStructure && !readOnly ? <BlockStructurePlugin allowNesting={config.features.nestedBlocks} registerInvariants={preset === "document"} /> : null}
        <CodeSurfacePlugin />
        {preset === "document" && !readOnly ? <CodeBlockKeyPlugin /> : null}
        {preset === "document" && !readOnly ? <OutlinePastePlugin /> : null}
        {preset === "document" && !readOnly ? <><InlineFormatPlugin /><OutlineTools /></> : null}
        {preset === "document" && !readOnly ? <RoamSyntaxPlugin /> : null}
        {preset === "document" ? <RoamTableRenderer /> : null}
        {preset === "document" ? <OrderedListIndexPlugin showMarkers /> : null}
        {wikilinks && !readOnly ? <WikilinksPlugin allowCreate={wikilinks.allowCreate} labels={wikilinks.labels} search={wikilinks.search} /> : null}
        {blockRefs && !readOnly ? <BlockRefsPlugin labels={blockRefs.labels} search={blockRefs.search} /> : null}
        {embeds && !readOnly ? <EmbedsPlugin labels={embeds.labels} search={embeds.search} /> : null}
        {registerStateReader ? <EditorStateReaderPlugin register={registerStateReader} /> : null}
        {registerClear ? <EditorClearPlugin register={registerClear} /> : null}
        {registerActions ? <EditorActionsPlugin registerActions={registerActions} /> : null}
        {autoFocus && !readOnly ? <EditorAutoFocusPlugin autoFocus={autoFocus} /> : null}
        {onChange ? <EditorChangePlugin onChange={onChange} /> : null}
        {onSend && !readOnly ? <ChatSendPlugin onSend={onSend} sendMode={sendMode} /> : null}
        {children}
        </MegaBlockSplitMode>
      </div>
    </LexicalComposer>
    </EditorWorkspaceBaseContext.Provider>
  );

  if (collabActive) {
    return <MegaDocCollabRoot>{editorTree}</MegaDocCollabRoot>;
  }
  return editorTree;
}
