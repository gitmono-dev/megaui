"use client";
import { useRef, useState, useEffect } from "react";
import {
  Excalidraw,
  MainMenu,
  restoreElements,
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { megaGet, megaPost, MegaApiError } from "@megaui/ui/query";
import { docWorkspaceLabels } from "@megaui/i18n";
import { useTranslation } from "@/hooks/use-translation";
import styles from "./doc-tools.module.css";

type Drawing = { revision: number; scene: Parameters<typeof restoreElements>[0] };

// jsonb reorders object keys. Excalidraw updates the nonce for each edit.
function signature(scene: Drawing["scene"]) {
  return JSON.stringify(
    scene?.filter((e) => !e.isDeleted).map((e) => [e.id, e.versionNonce]) ?? [],
  );
}
type Branch = { id: string; parent: string; text: string };
function mindMap(nodes: Branch[]) {
  const shapes: NonNullable<Parameters<typeof convertToExcalidrawElements>[0]> = [];
  const points = new Map<string, { x: number; y: number }>();
  let row = 0;
  function place(node: Branch, depth: number): number {
    const children = nodes.filter((n) => n.parent === node.id);
    const ys = children.map((n) => place(n, depth + 1));
    const y = ys.length ? (ys[0]! + ys[ys.length - 1]!) / 2 : row++ * 132;
    const x = depth * 342;
    points.set(node.id, { x, y });
    shapes.push({
      type: "rectangle",
      id: node.id,
      x,
      y,
      width: 244,
      height: 94,
      roughness: 0,
      backgroundColor: depth === 0 ? "#a5d8ff" : depth === 1 ? "#d3f9d8" : "#f1f3f5",
      strokeColor: "#495057",
      strokeWidth: 1,
      label: {
        text: node.text.length > 58 ? node.text.slice(0, 57) + "…" : node.text,
        fontSize: 16,
        fontFamily: 2,
      },
    });
    return y;
  }
  place(nodes[0]!, 0);
  for (const n of nodes.slice(1)) {
    const from = points.get(n.parent)!;
    const to = points.get(n.id)!;
    shapes.push({
      type: "arrow",
      x: from.x + 244,
      y: from.y + 47,
      points: [
        [0, 0],
        [to.x - from.x - 244, to.y - from.y],
      ],
      strokeColor: "#748ffc",
      roughness: 0,
      start: { id: n.parent },
      end: { id: n.id },
    });
  }
  return convertToExcalidrawElements(shapes);
}

export default function DocBoard({
  doc,
  branches,
  block,
  editable,
  close,
}: {
  doc: string;
  branches?: Branch[];
  block: string;
  editable: boolean;
  close: () => void;
}) {
  const path = ["docs", doc, "board", block];
  const { locale, t } = useTranslation();
  const l = docWorkspaceLabels[locale];
  const client = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const query = useQuery({
    queryKey: path,
    queryFn: () => megaGet<Drawing>(path),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [seed] = useState(() => (branches?.length ? mindMap(branches) : undefined));
  const save = useMutation({
    mutationFn: (drawing: Drawing) => megaPost<Drawing>(path, drawing),
    onSuccess: (data) => {
      client.setQueryData(path, data);
      setDirty(false);
    },
  });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  function persist() {
    if (!api.current || !query.data) return;
    const scene = api.current.getSceneElements().map((e) => ({ ...e, link: null }));
    if (
      scene.length > 3000 ||
      scene.some(
        (e) =>
          ![
            "rectangle",
            "ellipse",
            "diamond",
            "line",
            "arrow",
            "text",
            "freedraw",
            "frame",
          ].includes(e.type),
      ) ||
      JSON.stringify(scene).length > 1500000
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    save.mutate({ scene, revision: query.data.revision });
  }
  function dismiss() {
    if (!save.isPending && (!dirty || window.confirm(l.unsaved))) close();
  }
  return (
    <dialog
      ref={ref}
      className={styles.canvas}
      aria-label={l.board}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className={styles.bar}>
        <strong>{l.board}</strong>
        {editable && (
          <button type="button" disabled={!ready || save.isPending} onClick={persist}>
            {l.saveBoard}
          </button>
        )}
        <button type="button" disabled={save.isPending} onClick={dismiss}>
          {l.close}
        </button>
        {invalid ? (
          <span role="alert">{l.invalidBoard}</span>
        ) : save.isError ? (
          <span role="alert">
            {save.error instanceof MegaApiError && save.error.status === 409
              ? l.boardConflict
              : l.failed}
          </span>
        ) : save.isSuccess && !dirty ? (
          <span role="status">{l.saved}</span>
        ) : null}
      </div>
      {query.isPending ? (
        t.workspace.docs.loading
      ) : query.isError ? (
        <p role="alert">{l.loadFailed}</p>
      ) : (
        <div
          style={{ height: "calc(100% - 54px)", pointerEvents: save.isPending ? "none" : "auto" }}
        >
          <Excalidraw
            langCode={locale === "en" ? "en" : "zh-CN"}
            viewModeEnabled={!editable || save.isPending}
            excalidrawAPI={(value) => {
              api.current = value;
              setReady(true);
            }}
            initialData={{
              elements:
                seed && !query.data.revision ? seed : restoreElements(query.data.scene, null),
              scrollToContent: true,
            }}
            UIOptions={{
              tools: { image: false },
              canvasActions: {
                loadScene: false,
                saveToActiveFile: false,
                saveAsImage: false,
                export: false,
              },
            }}
            onChange={(elements) => {
              if (editable && api.current && !save.isPending)
                setDirty(signature(elements) !== signature(query.data.scene));
            }}
            validateEmbeddable={false}
            onLinkOpen={(_, event) => event.preventDefault()}
          >
            <MainMenu>
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
            </MainMenu>
          </Excalidraw>
        </div>
      )}
    </dialog>
  );
}
