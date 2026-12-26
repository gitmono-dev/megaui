"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { extractBlockSubtreeJSON, type Doc } from "@megaui/core";
import { MegaApiError, megaGet, megaQueryKeys } from "@megaui/ui/query";
import { MegaContentReader } from "@megaui/ui/content/reader";
import { InlineEmbedContext, DocReferenceTitles } from "@megaui/ui/content/editor";
import { MEGA_TOKENS } from "@megaui/ui/tokens";
import { useTranslation } from "@/hooks/use-translation";
import { docTitleIndex, pageTitles } from "./doc-title-index";
import { DocWriter, type DocWriterChrome } from "./doc-writer";
import { docHref } from "./doc-discovery";
import { useDesk } from "./doc-desk";
import styles from "./doc-tools.module.css";

export type Panel = {
  id: string;
  block?: string;
  collapsed?: boolean;
  kind?: "block" | "references";
};
export function panelKey(panel: Panel) {
  return panel.kind ? JSON.stringify([panel.id, panel.kind, panel.block]) : panel.id;
}

export function MirrorTarget({
  block,
  owner,
  mount,
}: {
  block: string;
  owner: string;
  mount: (block: string, element: HTMLElement | null) => void;
}) {
  const attach = useCallback((node: HTMLElement | null) => mount(block, node), [block, mount]);
  return (
    <div
      data-mega-docs="sidebar-editor"
      data-doc-owner={owner}
      data-mega-content="outliner"
      ref={attach}
      style={{ position: "relative" }}
    />
  );
}
export function parsePanels(raw: string[], current: string) {
  const panels: Panel[] = [];
  for (const value of raw) {
    try {
      const tuple: unknown = JSON.parse(value);
      if (!Array.isArray(tuple)) continue;
      const [id, block, collapsed, kind] = tuple;
      if (typeof id !== "string" || !/^[\w-]+$/.test(id)) continue;
      if (block != null && (typeof block !== "string" || !/^[\w-]+$/.test(block))) continue;
      if (id === current && !block) continue;
      const panel: Panel = {
        id,
        block: block ?? undefined,
        collapsed: collapsed === true,
        kind: id === current ? (kind === "references" ? "references" : "block") : undefined,
      };
      if (!panels.some((other) => panelKey(other) === panelKey(panel))) panels.push(panel);
    } catch {
      continue;
    }
  }
  return panels;
}

export { announceDocChange } from "./doc-discovery";

// A soft WebSocket disconnect can miss an epoch eviction. Recheck permissions
// and revision without downloading every version of an open document.
export function useDocSession(doc?: Doc) {
  const client = useQueryClient();
  const id = doc?.id;
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let pending = false;
    const check = async () => {
      if (document.hidden || !navigator.onLine || pending) return;
      pending = true;
      try {
        const state = await megaGet<{
          title: string;
          epoch: number;
          revision: number;
          canEdit: boolean;
        }>(["docs", id, "session-state"]);
        const current = client.getQueryData<Doc>(megaQueryKeys.doc(id));
        if (cancelled || !current || !state.epoch) return;
        if (
          current.title !== state.title ||
          current.canEdit !== state.canEdit ||
          state.epoch > (current.botWriteEpoch ?? 1) ||
          state.revision > (current.bodyRevision ?? 1)
        ) {
          void client.invalidateQueries({ queryKey: megaQueryKeys.doc(id), exact: true });
          void client.invalidateQueries({ queryKey: megaQueryKeys.titleIndex() });
          void client.invalidateQueries({ queryKey: megaQueryKeys.embedResolves() });
        }
      } catch (error) {
        if (!cancelled && error instanceof MegaApiError && [401, 403, 404].includes(error.status)) {
          void client.invalidateQueries({ queryKey: megaQueryKeys.docs() });
          void client.invalidateQueries({ queryKey: megaQueryKeys.embedResolves() });
        }
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [client, id]);
}

export function useDocUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("megaui.doc-changes");
    const refresh = () => {
      for (const queryKey of [
        megaQueryKeys.docs(),
        ["mega", "links", "backlinks"],
        megaQueryKeys.contentLinkGraph(),
        megaQueryKeys.embedResolves(),
      ]) {
        void client.invalidateQueries({ queryKey });
      }
    };
    channel.onmessage = refresh;
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      channel.close();
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [client]);
}

export function useDocPanels(current: string, user?: string) {
  const params = useSearchParams();
  const pathname = usePathname();
  const cloud = useDesk();
  const remote = cloud.entries.find((entry) => entry.key === "set:" + current)?.value;
  const key = "megaui.workspace:" + user + ":" + current;
  const panels = params?.has("v") ? [] : parsePanels(params?.getAll("panel") ?? [], current);
  const [saved, setSaved] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    try {
      setAvailable(!!user && !!localStorage.getItem(key));
    } catch {
      setAvailable(false);
    }
    setSaved(false);
  }, [key, user]);
  function replace(next: Panel[], push = false) {
    if (!params || !pathname || params.has("v")) return;
    const query = new URLSearchParams(params.toString());
    query.delete("panel");
    for (const panel of next)
      query.append("panel", JSON.stringify([panel.id, panel.block, !!panel.collapsed, panel.kind]));
    setSaved(false);
    const url = pathname + (query.size ? "?" + query : "");
    // Keep successive panel actions in sync while React is still rendering the last URL.
    if (push) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }
  return {
    panels,
    replace,
    saved,
    available: available || remote?.kind === "set",
    syncFailed: cloud.mutation.isError,
    destination(href: string, id: string) {
      if (!panels.length) return href;
      const url = new URL(href, location.origin);
      for (const panel of panels) {
        if (panel.id === id && panel.id !== current) {
          url.searchParams.append("panel", JSON.stringify([current, params?.get("block")]));
        } else {
          url.searchParams.append(
            "panel",
            JSON.stringify([panel.id, panel.block, !!panel.collapsed, panel.kind]),
          );
        }
      }
      return url.pathname + url.search + url.hash;
    },
    open(id: string, block?: string, kind: Panel["kind"] = "block") {
      if (id === current && !block) return;
      const panel: Panel = { id, block, kind: id === current ? kind : undefined };
      const stack = parsePanels(new URLSearchParams(location.search).getAll("panel"), current);
      replace([panel, ...stack.filter((p) => panelKey(p) !== panelKey(panel))], true);
    },
    save() {
      if (!user) return;
      const stack = new URLSearchParams(location.search).getAll("panel");
      cloud.mutation.mutate({
        key: "set:" + current,
        value: { kind: "set", doc: current, panels: stack },
      });
      try {
        localStorage.setItem(key, JSON.stringify(stack));
        setSaved(true);
        setAvailable(true);
      } catch {
        setSaved(false);
      }
    },
    restore() {
      if (!saved && remote?.kind === "set") {
        replace(parsePanels(remote.panels, current));
        return;
      }
      try {
        const data = JSON.parse(localStorage.getItem(key) ?? "null");
        if (Array.isArray(data)) replace(parsePanels(data, current));
      } catch {
        setAvailable(false);
      }
    },
  };
}

export function PagePanel({
  panel,
  onUpdate,
  onClose,
  dailyHeading,
  onRaise,
  user,
}: {
  panel: Panel;
  onUpdate: (next: Panel) => void;
  onClose?: () => void;
  dailyHeading?: React.ReactNode;
  onRaise?: () => void;
  user?: string;
}) {
  const { locale, t } = useTranslation();
  const label = t.workspace.docs;
  const [chrome, setChrome] = useState<DocWriterChrome | null>(null);
  const [toast, setToast] = useState<{ message: string } | null>(null);
  const { id, block, collapsed } = panel;
  const query = useQuery({
    queryKey: megaQueryKeys.doc(id),
    queryFn: () => megaGet<Doc>(["docs", id]),
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const doc = query.isSuccess ? query.data : undefined;
  useDocSession(doc);
  const titles = useQuery({
    ...docTitleIndex(user),
    enabled: !!doc?.body && /"mega-(ref|embed)"/.test(doc.body),
    select: pageTitles,
  });
  const base = "/" + locale + "/workspace";
  const change = (block?: string) => onUpdate({ ...panel, block });
  const body = doc && block ? extractBlockSubtreeJSON(doc.body, block) : doc?.body;
  return (
    <section
      data-mega-docs="page-panel"
      style={{
        borderBottom: "1px solid " + MEGA_TOKENS.border,
        color: MEGA_TOKENS.text,
        background: MEGA_TOKENS.bg,
      }}
    >
      <header className={styles.bar}>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? label.expandPanel : label.collapsePanel}
          onClick={() => onUpdate({ ...panel, collapsed: !collapsed })}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        {doc && dailyHeading ? dailyHeading : doc ? (
          <Link href={docHref(base, id, block)} style={{ flex: 1, overflowWrap: "anywhere" }}>
            {doc.title}
          </Link>
        ) : query.isPending ? (
          label.loading
        ) : (
          label.error
        )}
        {block && doc && (
          <button type="button" onClick={() => change()}>
            {t.workspace.docDetail.backToLatest}
          </button>
        )}
        {chrome && doc?.canEdit && <small role="status">{chrome.saveLabel}</small>}
        {onRaise && (
          <button type="button" aria-label={label.raisePanel} onClick={onRaise}>
            ↑
          </button>
        )}
        {onClose && (
          <button type="button" aria-label={t.workspace.docEdit.sidePanel.close} onClick={onClose}>
            ×
          </button>
        )}
      </header>
      <div hidden={collapsed} style={{ padding: "4px 14px 16px" }}>
        {toast && <p role="alert">{toast.message}</p>}
        <InlineEmbedContext.Provider value={null}>
          <DocReferenceTitles.Provider
            value={
              titles.isSuccess
                ? titles.data
                : Object.assign(new Map<string, string>(), { complete: true })
            }
          >
            {doc &&
              (body ? (
                user && doc.canEdit === true ? (
                  <DocWriter
                    doc={doc}
                    conflictMessage={label.apiErrors.MEGA_CONFLICT}
                    genericError={label.error}
                    forbiddenError={t.errors.mega.forbidden}
                    labels={t.workspace.docEdit}
                    onChromeChange={setChrome}
                    onToast={setToast}
                    panelFocus={{ blockId: block ?? null, onFocus: change, onExit: () => change() }}
                    onOpenBlock={change}
                  />
                ) : (
                  <MegaContentReader stateJSON={body} workspaceBase={base} />
                )
              ) : (
                t.workspace.docEdit.sidePanel.invalid
              ))}
          </DocReferenceTitles.Provider>
        </InlineEmbedContext.Provider>
      </div>
    </section>
  );
}
