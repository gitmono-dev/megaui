// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Issue } from "@megaui/core";
import { IssueDetailHeader } from "@/app/[lang]/workspace/issues/[n]/components/issue-detail-header";

vi.mock("next/link", () => ({
  default: (props: ComponentProps<"a">) => createElement("a", props),
}));

const issue: Issue = {
  id: "issue_7",
  number: 7,
  title: "Fix wikilink indexing",
  state: "open",
  priority: "P1",
  labels: [],
  linkedCLs: [],
  reactions: [],
  author: { id: "user_1", username: "ada", displayName: "Ada", avatarInitials: "A" },
  assignees: [],
  packageId: "pkg_engine",
  commentCount: 0,
  watcherIds: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("IssueDetailHeader", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it.each(["bpkYAz7VLFpY", undefined])("shows only the issue title when publicId is %s", async (publicId) => {
    await act(async () => {
      root.render(
        createElement(IssueDetailHeader, {
          backToListLabel: "Back to issues",
          canAct: false,
          closedLabel: "Closed",
          issue: { ...issue, publicId },
          metaTemplate: "{author} · {time} · {comments}",
          onWatch: vi.fn(),
          openLabel: "Open",
          watchLabel: "Watch",
          watchPending: false,
          watching: false,
          watchingLabel: "Watching",
          workspaceBase: "/en/workspace",
        }),
      );
    });

    const heading = container.querySelector('h1[data-mega-issues="detail-title"]');
    expect(heading).not.toBeNull();
    expect(heading?.textContent).toBe(issue.title);
    if (publicId) expect(heading?.textContent).not.toContain(publicId);
    expect(heading?.textContent).not.toContain("#7");
  });
});
