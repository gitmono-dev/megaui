import Link from "next/link";

import type { TreeNode } from "@megaui/core";
import { MegaBlobView } from "@megaui/ui/code-view";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";

import { CodeEntryList } from "../../components/code-entry-list";
import { DirectoryReadme } from "../../components/directory-readme";
import { codeImageUrl } from "../../components/image-path";
import type { SourceFilePayload } from "../lib/code-path-source";

export type CodePathContentState =
  | {
      readonly children: readonly TreeNode[];
      readonly kind: "directory";
      readonly pending: boolean;
      readonly readmeName?: string;
      readonly readme?: SourceFilePayload;
      readonly readmePending: boolean;
      readonly readmeError: boolean;
      readonly retryReadme: () => void;
    }
  | { readonly kind: "not-found" }
  | { readonly kind: "image" }
  | { readonly kind: "source-error"; readonly onRetry: () => void }
  | { readonly kind: "file-loading" }
  | { readonly markdown: string; readonly kind: "preview" }
  | {
      readonly forcePlainText: boolean;
      readonly kind: "blob";
      readonly sourceFile: SourceFilePayload;
    };

interface CodePathContentProps {
  readonly fullPath: string;
  readonly state: CodePathContentState;
  readonly workspaceBase: string;
}

const contentPadding = { padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2)` };
const sectionStyle = {
  background: MEGA_TOKENS.bg,
  borderBottom: `1px solid ${MEGA_TOKENS.border}`,
  padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
};

export function CodePathContent({ fullPath, state, workspaceBase }: CodePathContentProps) {
  const { t } = useTranslation();
  const code = t.workspace.code;

  switch (state.kind) {
    case "directory":
      return (
        <div data-mega-code="dir-table" style={{ padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2.25) calc(${MEGA_SPACING_TOKENS[8]} * 3.5) calc(${MEGA_SPACING_TOKENS[8]} * 5)` }}>
          {state.pending ? (
            <p aria-busy="true" data-mega-code="dir-loading">
              {code.loading}
            </p>
          ) : null}
          {!state.pending && state.children.length === 0 ? (
            <p data-mega-code="empty">{code.file.dir.empty}</p>
          ) : null}
          {!state.pending && state.children.length > 0 ? (
            <CodeEntryList path={fullPath} entries={state.children} workspaceBase={workspaceBase} rowType="dir-row" />
          ) : null}
          {state.readmeName && <section data-mega-code="directory-readme" aria-label={state.readmeName} style={{ marginTop: 24, border: `1px solid ${MEGA_TOKENS.border}`, borderRadius: 10, overflow: "hidden" }}>
            <h2 style={{ background: MEGA_TOKENS.subtle, borderBottom: `1px solid ${MEGA_TOKENS.border}`, fontSize: "var(--mega-density-font-size)", fontWeight: 600, margin: 0, padding: "10px 14px" }}>{state.readmeName}</h2>
            {state.readmePending && <p aria-busy="true" style={contentPadding}>{code.loading}</p>}
            {state.readmeError && <ContentError onRetry={state.retryReadme} />}
            {state.readme && <DirectoryReadme markdown={state.readme.content} path={fullPath} workspaceBase={workspaceBase} />}
          </section>}
        </div>
      );
    case "not-found":
      return (
        <div data-mega-code="not-found" role="status" style={contentPadding}>
          <h2>{code.file.notFoundTitle}</h2>
          <p>{code.file.notFoundBody.replace("{path}", fullPath)}</p>
          <Link href={`${workspaceBase}/code`}>{code.file.backToCode}</Link>
        </div>
      );
    case "source-error":
      return <ContentError onRetry={state.onRetry} />;
    case "image":
      return <div data-mega-code="image" style={{ ...contentPadding, overflow: "auto", textAlign: "center" }}>
        {/* Images are served by the authenticated, bounded image endpoint. */}
        <img src={codeImageUrl(fullPath)} alt={fullPath.split("/").at(-1) ?? fullPath} style={{ maxWidth: "100%", height: "auto" }} />
      </div>;
    case "file-loading":
      return (
        <div aria-busy="true" data-mega-code="file-loading" style={sectionStyle}>
          {code.loading}
        </div>
      );
    case "preview":
      return <DirectoryReadme markdown={state.markdown} path={fullPath.split("/").slice(0, -1).join("/")} workspaceBase={workspaceBase} />;
    case "blob":
      return (
        <div data-mega-code="blob" style={{ padding: "16px 24px 28px" }}>
          <MegaBlobView
            file={{
              contents: state.sourceFile.content,
              language: state.sourceFile.language,
              name: state.sourceFile.path.split("/").at(-1) ?? state.sourceFile.path,
            }}
            forcePlainText={state.forcePlainText}
            labels={{
              binaryFallback: code.file.contentUnavailable,
              copy: code.file.header.copy,
              copied: code.file.header.copied,
            }}
          />
        </div>
      );
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}

function ContentError({ onRetry }: { readonly onRetry: () => void }) {
  const { t } = useTranslation();
  const code = t.workspace.code;
  return (
    <div role="alert" style={{ ...sectionStyle, display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
      <p style={{ margin: 0 }}>{code.file.contentUnavailable}</p>
      <button data-mega-code="retry" onClick={onRetry} type="button">
        {code.retry}
      </button>
    </div>
  );
}
