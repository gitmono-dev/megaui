// megaui:apps/next-app/app/[lang]/workspace/components/kpi-strip.tsx@0ff3a9d
"use client";

import { ShellIcon, type ShellIconName } from "@megaui/ui/shell";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import type { HomeKpis } from "@/lib/adapter/home";

export interface KpiStripLabels {
  ci: Record<HomeKpis["mainCI"], string>;
  mainCI: string;
  mentions: string;
  myOpenIssues: string;
  reviewsRequested: string;
}

function StatTile({
  icon,
  label,
  value,
}: {
  icon: ShellIconName;
  label: string;
  value: string | number;
}) {
  return (
    <div
      data-mega-home="kpi"
      style={{
        background: "transparent",
        borderLeft: `1px solid ${MEGA_TOKENS.border}`,
        padding: `4px ${MEGA_SPACING_TOKENS[8]}`,
      }}
    >
      <div data-mega-home="kpi-label" style={{ alignItems: "center", color: MEGA_TOKENS.muted, display: "flex", gap: MEGA_SPACING_TOKENS[6] }}>
        <ShellIcon name={icon} size={14} />
        {label}
      </div>
      <div data-mega-home="kpi-value" style={{ color: MEGA_TOKENS.text, fontVariantNumeric: "tabular-nums", marginTop: MEGA_SPACING_TOKENS[4] }}>
        {value}
      </div>
    </div>
  );
}

export function KpiStrip({ kpis, labels }: { kpis: HomeKpis; labels: KpiStripLabels }) {
  return (
    <div
      data-mega-home="kpi-strip"
      style={{
        borderTop: `1px solid ${MEGA_TOKENS.border}`,
        display: "grid",
        gap: MEGA_SPACING_TOKENS[8],
        gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
        marginTop: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
        paddingTop: `calc(${MEGA_SPACING_TOKENS[8]} * 1.5)`,
      }}
    >
      <StatTile icon="git-pull" label={labels.reviewsRequested} value={kpis.reviewsRequested} />
      <StatTile icon="chat" label={labels.mentions} value={kpis.mentions} />
      <StatTile icon="diamond" label={labels.myOpenIssues} value={kpis.myOpenIssues} />
      <StatTile icon="code" label={labels.mainCI} value={labels.ci[kpis.mainCI]} />
    </div>
  );
}
