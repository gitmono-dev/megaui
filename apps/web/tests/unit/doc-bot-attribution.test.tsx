// @vitest-environment happy-dom
// BOT-14: Unit tests for DocMetaSidebar dual-principal Bot attribution (current badge, human overwrite hiding, permanent version history).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "@megaui/core";
import { getTranslation } from "@megaui/i18n";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { DocMetaSidebar } from "@/app/[lang]/workspace/docs/components/doc-meta-sidebar";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDoc(overrides: Partial<Doc> = {}): Doc {
  const alice = {
    id: "user-alice",
    username: "alice",
    displayName: "Alice",
    avatarInitials: "AL",
  };
  return {
    id: "doc-bot14",
    title: "Bot Attributed Spec",
    body: JSON.stringify({ root: { type: "root", version: 1, children: [] } }),
    excerpt: "",
    author: alice,
    collaborators: [alice],
    tags: [],
    linkedCLs: [],
    linkedIssues: [],
    versions: [
      {
        id: "ver-1",
        version: 1,
        author: alice,
        botAttribution: {
          id: "bot-1",
          slug: "spec-bot",
          displayName: "Spec Bot",
        },
        createdAt: "2026-12-06T01:00:00.000Z",
        summary: "Created document",
      },
      {
        id: "ver-2",
        version: 2,
        author: alice,
        botAttribution: {
          id: "bot-1",
          slug: "spec-bot",
          displayName: "Spec Bot",
        },
        createdAt: "2026-12-06T02:00:00.000Z",
        summary: "Updated by bot",
      },
    ],
    starred: false,
    preview: [],
    canEdit: true,
    viewCount: 1,
    commentCount: 0,
    botWriteEpoch: 2,
    bodyRevision: 2,
    botAttribution: {
      id: "bot-1",
      slug: "spec-bot",
      displayName: "Spec Bot",
    },
    createdAt: "2026-12-06T01:00:00.000Z",
    updatedAt: "2026-12-06T02:00:00.000Z",
    ...overrides,
  };
}

function makeLabels() {
  const detail = getTranslation("en").workspace.docDetail;
  return {
    botAttributionTitle: detail.meta.botAttributionTitle,
    botDelegatedBy: detail.meta.botDelegatedBy,
    botTagLabel: detail.meta.botTagLabel,
    collaborators: detail.meta.collaborators,
    linked: detail.meta.linked,
    none: detail.meta.none,
    recentVersions: detail.meta.recentVersions,
    roleAuthor: detail.meta.roleAuthor,
    roleEditor: detail.meta.roleEditor,
    tags: detail.meta.tags,
    versionAriaLabel: detail.versions.versionAriaLabel,
    versionLine: detail.versions.versionLine,
    savedVersion: detail.savedVersion,
    versionsTitle: detail.versions.title,
  };
}

describe("DocMetaSidebar Bot attribution (BOT-14)", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
  });

  it("shows current Bot badge and version badges, hides current badge after human edit while retaining historical version Bot badges", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const botDoc = makeDoc();
    await act(async () => {
      root!.render(
        <DocMetaSidebar
          doc={botDoc}
          labels={makeLabels()}
          locale="en"
          now="2026-12-06T03:00:00.000Z"
          pathname="/en/workspace/docs/doc-bot14"
          workspaceBase="/en/workspace"
        />,
      );
    });

    const currentSection = container.querySelector('[data-mega-docs="current-bot-attribution"]');
    expect(currentSection).not.toBeNull();
    const currentBadge = currentSection!.querySelector('[data-testid="bot-attribution-badge"]');
    expect(currentBadge).not.toBeNull();
    expect(currentBadge!.textContent).toContain("Spec Bot");
    expect(currentBadge!.textContent).toContain("Bot");
    expect(currentBadge!.textContent).toContain("delegated by Alice");

    const versionBadgesBefore = container.querySelectorAll(
      '[data-mega-docs="version-bot-attribution"] [data-testid="bot-attribution-badge"]',
    );
    expect(versionBadgesBefore.length).toBe(2);

    // Human edits doc -> doc.botAttribution becomes undefined, new v3 human version added, v1 & v2 keep Bot attribution
    const humanEditedDoc = makeDoc({
      botAttribution: undefined,
      bodyRevision: 3,
      versions: [
        ...botDoc.versions,
        {
          id: "ver-3",
          version: 3,
          author: botDoc.author,
          botAttribution: undefined,
          createdAt: "2026-12-06T02:30:00.000Z",
          summary: "Human polish",
        },
      ],
    });

    await act(async () => {
      root!.render(
        <DocMetaSidebar
          doc={humanEditedDoc}
          labels={makeLabels()}
          locale="en"
          now="2026-12-06T03:00:00.000Z"
          pathname="/en/workspace/docs/doc-bot14"
          workspaceBase="/en/workspace"
        />,
      );
    });

    // Current doc Bot badge is hidden after human overwrite
    expect(container.querySelector('[data-mega-docs="current-bot-attribution"]')).toBeNull();
    // Historical Bot versions retain their badges (v1 & v2), while v3 human version has none
    const versionBadgesAfter = container.querySelectorAll(
      '[data-mega-docs="version-bot-attribution"] [data-testid="bot-attribution-badge"]',
    );
    expect(versionBadgesAfter.length).toBe(2);
    expect(container.querySelector('[data-version="3"]')).toBeNull();
  });

  it("renders zero Bot attribution badges for purely human-authored docs", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const humanDoc = makeDoc({
      botAttribution: undefined,
      versions: [
        {
          id: "ver-h1",
          version: 1,
          author: makeDoc().author,
          botAttribution: undefined,
          createdAt: "2026-12-06T01:00:00.000Z",
          summary: "Created document",
        },
      ],
    });

    await act(async () => {
      root!.render(
        <DocMetaSidebar
          doc={humanDoc}
          labels={makeLabels()}
          locale="en"
          now="2026-12-06T03:00:00.000Z"
          pathname="/en/workspace/docs/doc-bot14"
          workspaceBase="/en/workspace"
        />,
      );
    });

    expect(container.querySelectorAll('[data-testid="bot-attribution-badge"]').length).toBe(0);
  });
});
