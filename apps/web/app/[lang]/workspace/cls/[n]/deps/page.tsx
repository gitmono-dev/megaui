// megaui-only (WA-10): lean deps page — dynamic xyflow graph + related panels.
"use client";

import { useQuery } from "@tanstack/react-query";
import { Network } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";

import type { ApiChange, DepEdge, DepNode, RelatedCL, SymbolUsage } from "@megaui/core";
import { MegaApiError, megaGet, megaQueryKeys } from "@megaui/ui/query";

import { WorkspaceLoading } from "@/app/[lang]/workspace/components/workspace-loading";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrentCL } from "../cl-route";

import shared from "../cl-subpage.module.css";
import styles from "./deps.module.css";

const DepGraph = dynamic(() => import("../components/dep-graph"), { ssr: false });

interface DependencyGraphView {
  nodes: readonly DepNode[];
  edges: readonly DepEdge[];
  apiChanges: readonly ApiChange[];
  relatedCLs: readonly RelatedCL[];
  symbolUsage: readonly SymbolUsage[];
  cycles: readonly (readonly string[])[];
}

type PillTone = "accent" | "success" | "danger" | "warning" | "merged" | "muted";

const API_TONE: Record<ApiChange["kind"], PillTone> = {
  added: "success",
  removed: "danger",
  note: "muted",
};

const RELATION_TONE: Record<RelatedCL["relation"], PillTone> = {
  blocks: "danger",
  "depends-on": "accent",
  supersedes: "merged",
  follows: "muted",
};

export default function CLDepsPage() {
  const cl = useCurrentCL();
  const { locale, t } = useTranslation();
  const depsText = t.workspace.clDetail.deps;
  const clNumber = cl.number;

  const depsQuery = useQuery({
    queryKey: megaQueryKeys.clDependencyGraph(clNumber),
    queryFn: () => megaGet<DependencyGraphView>(["cls", String(clNumber), "dependency-graph"]),
    retry: (count, error) => !(error instanceof MegaApiError && error.status === 404) && count < 2,
  });

  if (depsQuery.isPending) {
    return (
      <section aria-busy="true" className={`${shared.stack} ${styles.page}`} data-mega-cls="deps">
        <WorkspaceLoading label={depsText.loading} />
      </section>
    );
  }

  if (depsQuery.isError) {
    return (
      <section className={`${shared.stack} ${styles.page}`} data-mega-cls="deps">
        <div className={shared.errorBar} role="alert">
          <span>{depsText.error}</span>
          <button data-mega-cls="retry" onClick={() => void depsQuery.refetch()} type="button">
            {depsText.retry}
          </button>
        </div>
      </section>
    );
  }

  const view = depsQuery.data;

  return (
    <section className={`${shared.stack} ${styles.page}`} data-mega-cls="deps">
      {view.nodes.length === 0 ? (
        <section className={shared.panel}>
          <header className={shared.panelHeader}>
            <h2 className={shared.panelTitle}>
              <Network aria-hidden size={16} />
              {depsText.graph.title}
            </h2>
          </header>
          <p className={shared.empty} data-mega-cls="deps-empty">{depsText.graph.title}: —</p>
        </section>
      ) : (
        <DepGraph edges={view.edges} labels={depsText.graph} nodes={view.nodes} />
      )}

      <section className={shared.panel} data-mega-cls="api-diff">
        <header className={shared.panelHeader}>
          <h2 className={shared.panelTitle}>
            {depsText.api.title}
            <span className={shared.count}>{view.apiChanges.length}</span>
          </h2>
        </header>
        {view.apiChanges.length === 0 ? (
          <p className={shared.empty}>—</p>
        ) : (
          <ul className={styles.rowList}>
            {view.apiChanges.map((change) => (
              <li className={styles.row} data-mega-cls="api-change" key={change.id}>
                <span className={shared.pill} data-tone={API_TONE[change.kind]}>{change.kind}</span>
                <span className={`${shared.mono} ${styles.changeText}`}>{change.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.detailsGrid}>
        <section className={shared.panel} data-mega-cls="related-cls">
          <header className={shared.panelHeader}>
            <h2 className={shared.panelTitle}>
              {depsText.related.title}
              <span className={shared.count}>{view.relatedCLs.length}</span>
            </h2>
          </header>
          {view.relatedCLs.length === 0 ? (
            <p className={shared.empty}>—</p>
          ) : (
            <ul className={styles.rowList}>
              {view.relatedCLs.map((related) => (
                <li className={styles.row} data-mega-cls="related-cl" key={related.id}>
                  <span className={shared.pill} data-tone={RELATION_TONE[related.relation]}>
                    {depsText.related.relations[related.relation]}
                  </span>
                  {related.publicId ? (
                    <Link
                      className={`${shared.inlineLink} ${shared.mono} ${styles.idLink}`}
                      href={`/${locale}/workspace/cls/${related.publicId}`}
                    >
                      {related.publicId}
                    </Link>
                  ) : null}
                  {related.note ? <span className={`${shared.muted} ${styles.trailing}`}>{related.note}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={shared.panel} data-mega-cls="symbol-usage">
          <header className={shared.panelHeader}>
            <h2 className={shared.panelTitle}>
              {depsText.symbols.title}
              <span className={shared.count}>{view.symbolUsage.length}</span>
            </h2>
          </header>
          {view.symbolUsage.length === 0 ? (
            <p className={shared.empty}>—</p>
          ) : (
            <ul className={styles.rowList}>
              {view.symbolUsage.map((symbol) => (
                <li className={styles.row} data-mega-cls="symbol-row" key={symbol.id}>
                  <span className={styles.symbolName}>{symbol.symbol}</span>
                  <span className={`${shared.muted} ${styles.symbolMeta}`}>
                    {depsText.symbols.refs
                      .replace("{refs}", String(symbol.refs))
                      .replace("{files}", String(symbol.files))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
