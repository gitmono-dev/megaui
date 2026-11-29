"use client";

import { useRef, useState, type HTMLAttributes } from "react";
import { Bold, Code, Heading, Italic, Link as LinkIcon, List, ListChecks, ListOrdered, Quote } from "lucide-react";
import { MarkdownEditor, type MarkdownEditorHandle } from "@megaui/ui/markdown-editor";
import { useTranslation } from "@/hooks/use-translation";
import { MarkdownContent } from "./markdown-content";

type Props = Omit<HTMLAttributes<HTMLDivElement>, "onChange" | "placeholder"> & {
  value: string;
  onChange(value: string): void;
  placeholder: string;
  disabled?: boolean;
  minHeight?: number;
};

export function MarkdownComposer({ value, onChange, placeholder, disabled, minHeight, ...props }: Props) {
  const labels = useTranslation().t.workspace.issues.create;
  const editor = useRef<MarkdownEditorHandle>(null);
  const [preview, setPreview] = useState(false);
  return <div style={{ border: "1px solid var(--mega-border)", borderRadius: "var(--mega-control-radius)", background: "var(--mega-bg)", minWidth: 0 }}>
    <div role="group" aria-label={labels.formatting} style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: 6, borderBottom: "1px solid var(--mega-border)", background: "var(--mega-subtle)" }}>
      <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>{labels.write}</button>
      <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>{labels.preview}</button>
      {!preview && ([
        ["heading", Heading, "## ", ""], ["bold", Bold, "**", "**"], ["italic", Italic, "*", "*"],
        ["quote", Quote, "> ", ""], ["code", Code, "`", "`"], ["link", LinkIcon, "[", "](https://)"],
        ["bullets", List, "- ", ""], ["numbered", ListOrdered, "1. ", ""], ["task", ListChecks, "- [ ] ", ""],
      ] as const).map(([key, Icon, before, after]) => <button type="button" key={key} disabled={disabled}
        aria-label={labels.tools[key]} title={labels.tools[key]} onMouseDown={event => event.preventDefault()}
        onClick={() => editor.current?.wrapSelection(before, after)}><Icon size={16} aria-hidden="true" /></button>)}
    </div>
    {preview ? <div style={{ padding: 12, minHeight }}>{value.trim() ? <MarkdownContent text={value} /> : labels.emptyPreview}</div> :
      <MarkdownEditor {...props} editorRef={editor} value={value} onChange={onChange} placeholder={placeholder}
        disabled={disabled} minHeight={minHeight} style={{ padding: 12 }} />}
  </div>;
}
