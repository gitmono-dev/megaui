// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "@megaui/core";
import { getTranslation } from "@megaui/i18n";
import { MegaApiError } from "@megaui/ui/query";

const mocks = vi.hoisted(() => ({
  megaGet: vi.fn(),
  megaPatch: vi.fn(),
  megaPost: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: ReactNode; href: string }) =>
    createElement("a", { href, ...props }, children),
}));

vi.mock("@/hooks/use-translation", async () => {
  const { getTranslation: loadTranslation } = await import("@megaui/i18n");
  return {
    useTranslation: () => ({ t: loadTranslation("en"), locale: "en" }),
  };
});

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "user_1", name: "Ada" } } }) },
}));

vi.mock("@megaui/ui/query", async (original) => ({
  ...(await original<typeof import("@megaui/ui/query")>()),
  megaGet: mocks.megaGet,
  megaPatch: mocks.megaPatch,
  megaPost: mocks.megaPost,
}));

import {
  IssueReferences,
  type IssueBacklinkItem,
  type IssueReferencesLabels,
} from "@/app/[lang]/workspace/issues/[n]/components/issue-references";
import { IssueSidebar } from "@/app/[lang]/workspace/issues/[n]/components/issue-sidebar";
import { useIssueDetailData } from "@/app/[lang]/workspace/issues/[n]/hooks/use-issue-detail-data";

const LABELS: IssueReferencesLabels = {
  commentHint: "Comment",
  empty: "No docs or change lists reference this issue yet.",
  error: "Could not load references.",
  retry: "Retry",
  title: "Referenced by",
  typeCl: "CL",
  typeDoc: "Doc",
  typeIssue: "Issue",
  typeOther: "Ref",
};

const SAMPLE_ISSUE: Issue = {
  id: "issue_42",
  publicId: "clIssuePub42",
  number: 42,
  title: "Fix wikilink indexing",
  body: "Track references across Docs and CLs.",
  state: "open",
  priority: "P1",
  labels: [],
  linkedCLs: [10],
  linkedClPublicIds: ["clLinkedOnly", "clShared123"],
  reactions: [],
  author: { id: "user_1", username: "ada", displayName: "Ada", avatarInitials: "A" },
  assignees: [],
  packageId: "pkg_engine",
  commentCount: 0,
  watcherIds: ["user_1", "user_2"],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.megaGet.mockReset();
  mocks.megaPatch.mockReset();
  mocks.megaPost.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderReferences(
  items: readonly IssueBacklinkItem[] | undefined,
  options?: {
    isError?: boolean;
    isPending?: boolean;
    onRetry?: () => void;
    workspaceBase?: string;
  },
) {
  await act(async () => {
    root.render(
      createElement(IssueReferences, {
        isError: options?.isError ?? false,
        isPending: options?.isPending ?? false,
        items,
        labels: LABELS,
        loadingLabel: "Loading issues",
        onRetry: options?.onRetry,
        workspaceBase: options?.workspaceBase ?? "/en/workspace",
      }),
    );
  });
}

async function flushQueries() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("IssueReferences", () => {
  it("renders referencing Docs and CLs with kind badges, titles, and clickable deep-links", async () => {
    await renderReferences([
      {
        sourceType: "doc",
        sourceId: "doc_arch",
        sourceTitle: "Architecture Notes",
        sourceBlockId: "blk_1",
        sourcePath: ["Design", "Indexing"],
        contextSummary: "See #42 for indexing details",
        href: "/docs/doc_arch?block=blk_1",
      },
      {
        sourceType: "doc",
        sourceId: "doc_hash",
        sourceTitle: "Legacy Hash Doc",
        contextSummary: "Tracks #42 via hash",
        href: "/docs/doc_hash#block=blk_2",
      },
      {
        sourceType: "cl",
        sourceId: "cl_1",
        sourceTitle: "Wire issue backlinks",
        contextSummary: "Fixes #42",
        href: "/cls/clWire42",
      },
    ]);

    expect(container.querySelector('[data-mega-issues="references-count"]')?.textContent).toBe("3");

    const groups = [...container.querySelectorAll<HTMLElement>('[data-mega-issues="reference-group"]')];
    expect(groups).toHaveLength(3);

    expect(groups[0]!.getAttribute("data-kind")).toBe("doc");
    expect(groups[0]!.querySelector('[data-mega-issues="reference-kind"]')?.textContent).toContain("Doc");
    expect(groups[0]!.querySelector('a[data-mega-issues="reference-title"]')?.getAttribute("href")).toBe(
      "/en/workspace/docs/doc_arch",
    );
    expect(groups[0]!.querySelector('a[data-mega-issues="reference-item-link"]')?.getAttribute("href")).toBe(
      "/en/workspace/docs/doc_arch?block=blk_1",
    );
    expect(
      [...groups[0]!.querySelectorAll('[data-mega-issues="reference-path"] span:not([aria-hidden="true"])')].map(
        (el) => el.textContent,
      ),
    ).toEqual(["Design", "Indexing"]);

    expect(groups[1]!.querySelector('a[data-mega-issues="reference-item-link"]')?.getAttribute("href")).toBe(
      "/en/workspace/docs/doc_hash#block=blk_2",
    );

    expect(groups[2]!.getAttribute("data-kind")).toBe("cl");
    expect(groups[2]!.querySelector('[data-mega-issues="reference-kind"]')?.textContent).toContain("CL");
    expect(groups[2]!.querySelector('a[data-mega-issues="reference-title"]')?.getAttribute("href")).toBe(
      "/en/workspace/cls/clWire42",
    );
    expect(groups[2]!.textContent).toContain("clWire42");
    expect(groups[2]!.querySelector('a[data-mega-issues="reference-item-link"]')?.getAttribute("href")).toBe(
      "/en/workspace/cls/clWire42",
    );
  });

  it("groups repeated references from the same Doc or CL (including comments) and falls back to sourceTitle when empty", async () => {
    await renderReferences([
      {
        sourceType: "doc",
        sourceId: "doc_multi",
        sourceTitle: "Multi Ref Doc",
        sourceBlockId: "b1",
        contextSummary: "First block mention",
        href: "/docs/doc_multi?block=b1",
      },
      {
        sourceType: "doc",
        sourceId: "doc_multi",
        sourceTitle: "Multi Ref Doc",
        sourceBlockId: "b2",
        contextSummary: null,
        href: "/docs/doc_multi",
      },
      {
        sourceType: "doc_comment",
        sourceId: "dc_1",
        sourceTitle: "Multi Ref Doc",
        contextSummary: "Comment referencing #42",
        href: "/docs/doc_multi#comment-dc_1",
      },
      {
        sourceType: "cl",
        sourceId: "cl_row_1",
        sourceTitle: "Unified CL",
        contextSummary: "Description mentions #42",
        href: "/cls/clUni42",
      },
      {
        sourceType: "cl_comment",
        sourceId: "clc_1",
        sourceTitle: "Unified CL",
        contextSummary: "Review comment mentions #42",
        href: "/cls/clUni42#comment-clc_1",
      },
    ]);

    const groups = [...container.querySelectorAll<HTMLElement>('[data-mega-issues="reference-group"]')];
    expect(groups).toHaveLength(2);

    const docGroup = groups[0]!;
    expect(docGroup.querySelector("sup")?.textContent).toBe("3");
    const docItems = [...docGroup.querySelectorAll<HTMLAnchorElement>('a[data-mega-issues="reference-item-link"]')];
    expect(docItems).toHaveLength(3);
    expect(docItems[0]!.getAttribute("href")).toBe("/en/workspace/docs/doc_multi?block=b1");
    expect(docItems[1]!.getAttribute("href")).toBe("/en/workspace/docs/doc_multi?block=b2");
    expect(docItems[1]!.textContent?.trim()).toBe("Multi Ref Doc");
    expect(docItems[2]!.getAttribute("href")).toBe("/en/workspace/docs/doc_multi#comment-dc_1");
    expect(docItems[2]!.textContent).toContain("Comment");
    expect(docItems[2]!.textContent).toContain("Comment referencing #42");

    const clGroup = groups[1]!;
    expect(clGroup.querySelector("sup")?.textContent).toBe("2");
    const clItems = [...clGroup.querySelectorAll<HTMLAnchorElement>('a[data-mega-issues="reference-item-link"]')];
    expect(clItems).toHaveLength(2);
    expect(clItems[0]!.getAttribute("href")).toBe("/en/workspace/cls/clUni42");
    expect(clItems[1]!.getAttribute("href")).toBe("/en/workspace/cls/clUni42#comment-clc_1");
    expect(clItems[1]!.textContent).toContain("Review comment mentions #42");
  });

  it("handles loading, error retry, and empty states cleanly", async () => {
    await renderReferences(undefined, { isPending: true });
    expect(container.querySelector('[data-mega-issues="references-loading"]')?.textContent).toBe("Loading issues");
    expect(container.querySelector('[data-mega-issues="references-empty"]')).toBeNull();

    const onRetry = vi.fn();
    await renderReferences(undefined, { isError: true, isPending: false, onRetry });
    expect(container.querySelector('[data-mega-issues="references-error"]')?.textContent).toContain(
      "Could not load references.",
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-mega-issues="references-retry"]')?.click();
    });
    expect(onRetry).toHaveBeenCalledOnce();

    await renderReferences([]);
    expect(container.querySelector('[data-mega-issues="references-empty"]')?.textContent).toBe(
      "No docs or change lists reference this issue yet.",
    );
    expect(container.querySelector('[data-mega-issues="references-count"]')).toBeNull();
  });
});

describe("IssueSidebar referencing Docs & CLs", () => {
  it("shows referencing Docs and deduplicates CL backlinks against linkedClPublicIds", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mocks.megaGet.mockResolvedValue({ members: [], labels: [], projects: [], milestones: [] });

    const backlinks: IssueBacklinkItem[] = [
      {
        sourceType: "doc",
        sourceId: "doc_spec",
        sourceTitle: "Issue Spec",
        contextSummary: "Links #42",
        href: "/docs/doc_spec?block=b1",
      },
      {
        sourceType: "doc_comment",
        sourceId: "dc_9",
        sourceTitle: "Issue Spec",
        contextSummary: "Comment on #42",
        href: "/docs/doc_spec#comment-dc_9",
      },
      {
        sourceType: "cl",
        sourceId: "cl_shared",
        sourceTitle: "Shared CL Title",
        contextSummary: "Mentions #42",
        href: "/cls/clShared123",
      },
      {
        sourceType: "cl_comment",
        sourceId: "clc_9",
        sourceTitle: "Only Backlink CL",
        contextSummary: "Comment mentions #42",
        href: "/cls/clBacklinkOnly#comment-clc_9",
      },
    ];

    for (const canEdit of [false, true]) {
      await act(async () => {
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(IssueSidebar, {
              backlinks,
              backlinksPending: false,
              canEdit,
              issue: SAMPLE_ISSUE,
              linkedClsLabel: "Linked Change Lists",
              noneLabel: "None",
              packageLabel: "Package",
            }),
          ),
        );
      });

      const clSection = container.querySelector('[data-mega-issues="sidebar-cls"]')!;
      const clLinks = [...clSection.querySelectorAll("a")];
      expect(clLinks.map((a) => a.getAttribute("href"))).toEqual([
        "/en/workspace/cls/clLinkedOnly",
        "/en/workspace/cls/clShared123",
        "/en/workspace/cls/clBacklinkOnly",
      ]);
      expect(clLinks[0]!.textContent).toBe("clLinkedOnly");
      expect(clLinks[1]!.textContent).toBe("Shared CL Title (clShared123)");
      expect(clLinks[2]!.textContent).toBe("Only Backlink CL (clBacklinkOnly)");

      const docSection = container.querySelector('[data-mega-issues="sidebar-docs"]')!;
      const docLinks = [...docSection.querySelectorAll("a")];
      expect(docLinks).toHaveLength(1);
      expect(docLinks[0]!.getAttribute("href")).toBe("/en/workspace/docs/doc_spec");
      expect(docLinks[0]!.textContent).toBe("Issue Spec");

      expect(container.querySelector('[data-mega-issues="watchers"]')?.textContent).toBe("watchers: 2");
    }

    client.clear();
  });
});

describe("useIssueDetailData backlinks query", () => {
  it("queries links/backlinks with kind=issue and numeric issue.number even when URL uses publicId", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const en = getTranslation("en");

    mocks.megaGet.mockImplementation(async (path: string | readonly string[], query?: Record<string, unknown>) => {
      if (Array.isArray(path) && path[0] === "issues" && path.length === 2) {
        return SAMPLE_ISSUE;
      }
      if (Array.isArray(path) && path[2] === "comments") {
        return [];
      }
      if (Array.isArray(path) && path[0] === "links" && path[1] === "backlinks") {
        expect(query).toEqual({ kind: "issue", id: "42" });
        return {
          items: [
            {
              sourceType: "doc",
              sourceId: "doc_1",
              sourceTitle: "Plan Doc",
              contextSummary: "Links #42",
              href: "/docs/doc_1",
            },
          ],
        };
      }
      return [];
    });

    let latestResult: ReturnType<typeof useIssueDetailData> | undefined;
    function Harness() {
      latestResult = useIssueDetailData({
        actionMessages: en.workspace.issues.detail.toasts,
        errorMessages: en.errors.mega,
        issueNumber: "clIssuePub42",
        onCommentAdded: () => {},
        onToast: () => {},
        sessionUserId: "user_1",
        validNumber: true,
      });
      return null;
    }

    await act(async () => {
      root.render(
        createElement(QueryClientProvider, { client }, createElement(Harness)),
      );
    });
    await flushQueries();
    await flushQueries();

    expect(mocks.megaGet).toHaveBeenCalledWith(["links", "backlinks"], { kind: "issue", id: "42" });
    expect(latestResult?.backlinksQuery.data?.items).toHaveLength(1);
    expect(latestResult?.backlinksError).toBe(false);

    client.clear();
  });

  it("ignores 404 from backlinks endpoint while exposing non-404 errors", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const en = getTranslation("en");

    mocks.megaGet.mockImplementation(async (path: string | readonly string[]) => {
      if (Array.isArray(path) && path[0] === "issues" && path.length === 2) return SAMPLE_ISSUE;
      if (Array.isArray(path) && path[2] === "comments") return [];
      if (Array.isArray(path) && path[0] === "links") {
        throw new MegaApiError(404, "MEGA_NOT_FOUND", "Issue not found");
      }
      return [];
    });

    let latestResult: ReturnType<typeof useIssueDetailData> | undefined;
    function Harness() {
      latestResult = useIssueDetailData({
        actionMessages: en.workspace.issues.detail.toasts,
        errorMessages: en.errors.mega,
        issueNumber: "42",
        onCommentAdded: () => {},
        onToast: () => {},
        sessionUserId: "user_1",
        validNumber: true,
      });
      return null;
    }

    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
    });
    await flushQueries();
    await flushQueries();

    expect(latestResult?.backlinksQuery.isError).toBe(true);
    expect(latestResult?.backlinksError).toBe(false);

    client.clear();
  });
});
