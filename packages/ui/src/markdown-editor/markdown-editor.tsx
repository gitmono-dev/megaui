"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, type CSSProperties, type HTMLAttributes, type Ref } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { PlainTextPlugin } from "@lexical/react/LexicalPlainTextPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createLineBreakNode, $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isRangeSelection, $isTextNode, COMMAND_PRIORITY_HIGH, KEY_ENTER_COMMAND, type LexicalEditor } from "lexical";

export interface MarkdownEditorHandle {
  wrapSelection(before: string, after?: string): void;
  focus(): void;
}

export interface MarkdownEditorProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange" | "placeholder"> {
  value: string;
  onChange(value: string): void;
  placeholder: string;
  disabled?: boolean;
  minHeight?: number | string;
  editorRef?: Ref<MarkdownEditorHandle>;
}

function $setText(value: string) {
  const root = $getRoot();
  root.clear();
  const paragraph = $createParagraphNode();
  const lines = value.split("\n");
  lines.forEach((line, i) => {
    if (i) paragraph.append($createLineBreakNode());
    if (line) paragraph.append($createTextNode(line));
  });
  root.append(paragraph);
}

function EditorBridge({ value, disabled, editorRef }: { value: string; disabled: boolean; editorRef?: Ref<MarkdownEditorHandle> }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.setEditable(!disabled);
  }, [disabled, editor]);
  useEffect(() => {
    const current = editor.getEditorState().read(() => $getRoot().getTextContent());
    if (current !== value) editor.update(() => $setText(value));
  }, [editor, value]);
  useEffect(() => editor.registerCommand(KEY_ENTER_COMMAND, event => {
    if (event?.isComposing || event?.ctrlKey || event?.metaKey || event?.altKey) return false;
    event?.preventDefault();
    const selection = $getSelection();
    if ($isRangeSelection(selection)) selection.insertLineBreak();
    return true;
  }, COMMAND_PRIORITY_HIGH), [editor]);
  useImperativeHandle(editorRef, () => ({
    focus: () => editor.focus(),
    wrapSelection: (before, after = "") => editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        $getRoot().selectEnd();
        selection = $getSelection();
      }
      if ($isRangeSelection(selection)) {
        const selected = selection.getTextContent();
        selection.insertText(before + selected + after);
        const node = selection.anchor.getNode();
        if ($isTextNode(node) && selection.anchor.offset >= selected.length + after.length) {
          const end = selection.anchor.offset - after.length;
          selection.anchor.set(node.getKey(), end - selected.length, "text");
          selection.focus.set(node.getKey(), end, "text");
        }
      }
      editor.focus();
    }),
  }), [editor, editorRef]);
  return null;
}

/** A controlled, plain Markdown source editor backed by Lexical. */
export const MarkdownEditor = forwardRef<HTMLDivElement, MarkdownEditorProps>(function MarkdownEditor(
  { value, onChange, placeholder, disabled = false, minHeight = 96, editorRef, style, ...props }, ref,
) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const initial = useMemo(() => ({
    namespace: "megaui-markdown-source",
    onError: (error: Error) => { throw error; },
    editorState: () => $setText(value),
  // Initial state is only read at mount; subsequent values are synced by EditorBridge.
  }), []);
  const editableStyle: CSSProperties = { minHeight, outline: "none", whiteSpace: "pre-wrap", overflowWrap: "anywhere", ...style };
  return <LexicalComposer initialConfig={initial}>
    <div style={{ position: "relative", minWidth: 0 }}>
      <PlainTextPlugin
        contentEditable={<ContentEditable {...props} ref={ref} aria-label={props["aria-label"] ?? placeholder} aria-placeholder={undefined} style={editableStyle} />}
        placeholder={<span aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, padding: style?.padding, color: "var(--mega-muted)", pointerEvents: "none" }}>{placeholder}</span>}
        ErrorBoundary={LexicalErrorBoundary}
      />
    </div>
    <HistoryPlugin />
    <EditorBridge value={value} disabled={disabled} editorRef={editorRef} />
    <OnChangePlugin onChange={(state, editor: LexicalEditor) => {
      if (!editor.isEditable()) return;
      state.read(() => onChangeRef.current($getRoot().getTextContent()));
    }} />
  </LexicalComposer>;
});
