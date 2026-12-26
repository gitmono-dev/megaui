// megaui:apps/next-app/.../docs/graph/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-13): lean graph page — GET /api/mega/graph +
// dynamic xyflow view; hrefs prefixed with workspaceBase.
"use client";

import { WorkspaceLoading } from "../../components/workspace-loading";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useCallback, useState } from "react";

import { MegaApiError, megaGet, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_SPACING_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";

import { neighborhood } from "./components/neighborhood";
import { ArrowLeft } from "lucide-react";
import styles from "./graph.module.css";
import type { ContentLinkGraph } from "./components/graph-view";

const ContentLinkGraphView = dynamic(() => import("./components/graph-view"), { ssr: false });

export default function DocsGraphPage() {
  return (
    <Suspense>
      <GraphPage />
    </Suspense>
  );
}

function GraphPage() {
  const center = useSearchParams()?.get("doc") ?? null;
  const [orphans, setOrphans] = useState(true);
  const [daily, setDaily] = useState(true);
  const { locale, t } = useTranslation();
  const router = useRouter();
  const graphText = t.workspace.docs.graph;
  const workspaceBase = `/${locale}/workspace`;

  const graphQuery = useQuery({
    queryKey: megaQueryKeys.contentLinkGraph(),
    queryFn: () => megaGet<ContentLinkGraph>("graph"),
    retry: (count, error) => !(error instanceof MegaApiError && error.status === 404) && count < 2,
  });

  const onNavigate = useCallback(
    (href: string) => {
      const path = href.startsWith("/") ? href : `/${href}`;
      router.push(`${workspaceBase}${path}`);
    },
    [router, workspaceBase],
  );

  if (graphQuery.isPending) {
    return (
      <main aria-busy="true" data-mega-docs="graph">
        <WorkspaceLoading label={graphText.loading} variant="page" />
      </main>
    );
  }

  if (graphQuery.isError) {
    return (
      <main data-mega-docs="graph" style={{ padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
        <div role="alert" style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
          <p style={{ margin: 0 }}>{graphText.error}</p>
          <button data-mega-docs="retry" onClick={() => void graphQuery.refetch()} type="button">
            {graphText.retry}
          </button>
        </div>
      </main>
    );
  }

  const graph = neighborhood(graphQuery.data, center, orphans, daily);
  const labels = t.workspace.docs;
  return (
    <main data-mega-docs="graph" className={styles.graph}>
      <div className={styles.toolbar}>
        <Link href={workspaceBase + "/docs"} aria-label={labels.sidebar.allDocs}>
          <ArrowLeft size={16} />
          <strong data-mega-docs="graph-title">{graphText.title}</strong>
        </Link>
        <select
          aria-label={labels.nearby}
          value={center ?? ""}
          onChange={(event) =>
            router.push(
              workspaceBase +
                "/docs/graph" +
                (event.target.value ? "?doc=" + encodeURIComponent(event.target.value) : ""),
            )
          }
        >
          <option value="">{labels.allGraph}</option>
          {graphQuery.data.nodes
            .filter((node) => node.kind === "doc")
            .map((node) => (
              <option value={node.entityId} key={node.id}>
                {node.title}
              </option>
            ))}
        </select>
        {!center && (
          <label>
            <input
              type="checkbox"
              checked={orphans}
              onChange={(e) => setOrphans(e.target.checked)}
            />
            {labels.orphans}
          </label>
        )}
        <label>
          <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} />
          {labels.dailyPages}
        </label>
        <output>
          {graph.nodes.length} · {graph.edges.length}
        </output>
      </div>
      <ContentLinkGraphView
        key={JSON.stringify([center, orphans, daily])}
        graph={graph}
        labels={graphText}
        onNavigate={onNavigate}
      />
    </main>
  );
}
