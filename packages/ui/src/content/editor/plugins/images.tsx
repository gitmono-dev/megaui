"use client";

import * as React from "react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { $getRoot, $getSelection, $isRangeSelection, $isTextNode, COMMAND_PRIORITY_HIGH, COMMAND_PRIORITY_LOW, PASTE_COMMAND, type LexicalNode } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, generateBlockId, $isMegaCodeBlockNode, $isMegaBlockNode, parseRoamImageSource, type MegaBlockNode } from "@megaui/content";
import { $getSelectedMegaBlock, $selectFollowingMegaBlock } from "../commands";
import { $createEditorImageNode } from "../image-node";
import { $megaCodeBlockFromNode } from "./code-block";
import { OPEN_IMAGE_DIALOG_COMMAND } from "./image-command";

export interface ImagePluginLabels {
  dialog: string;
  url: string;
  alt: string;
  file: string;
  insert: string;
  cancel: string;
  invalid: string;
  uploading: string;
  retry?: string;
  tooLarge?: string;
}

function findBlock(blockId: string, nodes: readonly LexicalNode[]): MegaBlockNode | null {
  for (const node of nodes) {
    if (!$isMegaBlockNode(node)) continue;
    if (node.getBlockId() === blockId) return node;
    const child = findBlock(blockId, node.getChildren());
    if (child) return child;
  }
  return null;
}

/** A pasted Roam image uses the standard Markdown image form. */
export function parseRoamImage(text: string): { src: string; alt: string } | null {
  const image = parseRoamImageSource(text.trim());
  if (!image) return null;
  try {
    const url = new URL(image.src);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return { src: url.toString(), alt: image.alt };
  } catch {
    return null;
  }
}

export function ImagePlugin({ labels, upload, onError }: {
  labels: ImagePluginLabels;
  upload: (file: File) => Promise<string>;
  onError: (error: unknown) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const [blockId, setBlockId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const [invalid, setInvalid] = useState(false);

  const insert = useCallback((targetId: string, src: string, imageAlt: string) => {
    editor.update(() => {
      let block = findBlock(targetId, $getRoot().getChildren());
      if (targetId.startsWith("code:")) {
        const findCode = (nodes: LexicalNode[]): LexicalNode | undefined => {
          for(const node of nodes){
            if($isMegaCodeBlockNode(node) && node.getBlockId()===targetId.slice(5))return node;
            if($isMegaBlockNode(node)){
              const child=findCode(node.getChildren());
              if(child)return child;
            }
          }
        };
        const code = findCode($getRoot().getChildren());
        if (!code) return;
        block = $createMegaBlock("text", generateBlockId());
        code.insertAfter(block);
      }
      if (!block) return;
      block.append($createEditorImageNode({ src, alt: imageAlt }));
      $selectFollowingMegaBlock(block);
    });
    setBlockId(null);
    setFailedFile(null);
    setTooLarge(false);
    setUrl("");
    setAlt("");
    setInvalid(false);
    queueMicrotask(() => editor.focus());
  }, [editor]);

  const insertFile = useCallback(async (targetId: string, file: File) => {
    setFailedFile(null);
    setInvalid(false);
    setTooLarge(file.size > 10 * 1024 * 1024);
    if (file.size > 10 * 1024 * 1024) {
      setBlockId(targetId);
      return;
    }
    if (!/^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type)) {
      setBlockId(targetId);
      setInvalid(true);
      return;
    }
    setBusy(true);
    try {
      const src = await upload(file);
      insert(targetId, src, alt || file.name);
    } catch (error) {
      setBlockId(targetId);
      setFailedFile(file);
      onError(error);
    } finally {
      setBusy(false);
    }
  }, [alt, insert, onError, upload]);

  useEffect(() => editor.registerCommand(OPEN_IMAGE_DIALOG_COMMAND, (targetId) => {
    setBlockId(targetId);
    return true;
  }, COMMAND_PRIORITY_LOW), [editor]);

  useEffect(() => editor.registerCommand(PASTE_COMMAND, (event) => {
    if (!("clipboardData" in event)) return false;
    const file = [...(event.clipboardData?.files ?? [])].find((candidate) => candidate.type.startsWith("image/"));
    const current = $getSelection();
    const code = file && $isRangeSelection(current) ? $megaCodeBlockFromNode(current.anchor.getNode()) : null;
    const targetId = code ? "code:" + code.getBlockId() : $getSelectedMegaBlock()?.getBlockId();
    if (!targetId) return false;
    if (!file) {
      const selection = $getSelection();
      if ($isRangeSelection(selection) && ($megaCodeBlockFromNode(selection.anchor.getNode()) || selection.getNodes().some((node) => $isTextNode(node) && node.hasFormat("code")))) return false;
      const image = parseRoamImage(event.clipboardData?.getData("text/plain") ?? "");
      if (!image) return false;
      event.preventDefault();
      insert(targetId, image.src, image.alt);
      return true;
    }
    event.preventDefault();
    void insertFile(targetId, file);
    return true;
  }, COMMAND_PRIORITY_HIGH), [editor, insert, insertFile]);

  if (!blockId || typeof document === "undefined") return null;
  return createPortal(
    <div aria-label={labels.dialog} data-mega-content="image-dialog" role="dialog">
      <form onSubmit={(event) => {
        event.preventDefault();
        try {
          const parsed = new URL(url);
          if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error("Invalid image URL");
          insert(blockId, parsed.toString(), alt);
        } catch {
          setInvalid(true);
        }
      }}>
        <h2>{labels.dialog}</h2>
        <label>{labels.url}<input autoFocus onChange={(event) => { setUrl(event.target.value); setInvalid(false); }} type="url" value={url} /></label>
        <label>{labels.alt}<input onChange={(event) => setAlt(event.target.value)} type="text" value={alt} /></label>
        <label>{labels.file}<input accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" disabled={busy} onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value="";
          if (file) void insertFile(blockId, file);
        }} type="file" /></label>
        {tooLarge && <p role="alert">{labels.tooLarge ?? labels.invalid}</p>}
        {failedFile && (
          <button type="button" disabled={busy} onClick={() => void insertFile(blockId, failedFile)}>
            {labels.retry ?? labels.file} · {failedFile.name}
          </button>
        )}
        {invalid ? <p role="alert">{labels.invalid}</p> : null}
        {busy ? <p role="status">{labels.uploading}</p> : null}
        <div data-mega-content="image-dialog-actions">
          <button
            disabled={busy}
            onClick={() => {
              setBlockId(null);
              setFailedFile(null);
              setTooLarge(false);
              setAlt("");
              setUrl("");
              setInvalid(false);
            }}
            type="button"
          >
            {labels.cancel}
          </button>
          <button disabled={busy || !url.trim()} type="submit">
            {labels.insert}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
