import Link from "next/link";

import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

interface CodePathHeaderProps {
  readonly breadcrumbAriaLabel: string;
  readonly codeLabel: string;
  readonly isDirectory: boolean;
  readonly pathSegments: readonly string[];
  readonly previewAvailable: boolean;
  readonly previewLabel: string;
  readonly tabsAriaLabel: string;
  readonly workspaceBase: string;
  readonly workspaceName: string;
  readonly selectedTab: "code" | "preview";
  readonly onTabChange: (tab: "code" | "preview") => void;
}

const headerStyle = {
  background: MEGA_TOKENS.subtle,
  borderBottom: `1px solid ${MEGA_TOKENS.border}`,
  padding: "12px 24px",
};

export function CodePathHeader({
  breadcrumbAriaLabel,
  codeLabel,
  isDirectory,
  pathSegments,
  previewAvailable,
  previewLabel,
  tabsAriaLabel,
  workspaceBase,
  workspaceName,
  selectedTab,
  onTabChange,
}: CodePathHeaderProps) {
  return (
    <header style={headerStyle}>
      <nav aria-label={breadcrumbAriaLabel} data-mega-code="breadcrumb">
        <Link
          href={`${workspaceBase}/code`}
          style={{ color: MEGA_TOKENS.muted, textDecoration: "none" }}
        >
          {workspaceName}
        </Link>
        {pathSegments.map((segment, index) => {
          const hrefPath = pathSegments
            .slice(0, index + 1)
            .map(encodeURIComponent)
            .join("/");
          return (
            <span key={hrefPath}>
              <span style={{ color: MEGA_TOKENS.muted }}> / </span>
              <Link
                href={`${workspaceBase}/code/${hrefPath}`}
                style={{ color: MEGA_TOKENS.text, fontFamily: MEGA_TOKENS.fontMono, fontWeight: 550, textDecoration: "none" }}
              >
                {segment}
              </Link>
            </span>
          );
        })}
      </nav>
      {!isDirectory && previewAvailable ? (
        <div
          aria-label={tabsAriaLabel}
          role="tablist"
          style={{
            display: "flex",
            gap: MEGA_SPACING_TOKENS[8],
            marginTop: MEGA_SPACING_TOKENS[8],
          }}
        >
          <button role="tab" aria-selected={selectedTab === "preview"} data-mega-code="tab-preview" onClick={() => onTabChange("preview")} type="button">
            {previewLabel}
          </button>
          <button role="tab" aria-selected={selectedTab === "code"} data-mega-code="tab-code" onClick={() => onTabChange("code")} type="button">
            {codeLabel}
          </button>
        </div>
      ) : null}
    </header>
  );
}
