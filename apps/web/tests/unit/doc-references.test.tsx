// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: ReactNode; href: string }) =>
    createElement("a", { href, ...props }, children),
}));

import {
  DocReferences,
  type DocLinkedRefItem,
  type DocReferencesLabels,
} from "@/app/[lang]/workspace/docs/components/doc-references";

const LABELS: DocReferencesLabels = {
  empty: "No linked references",
  title: "Linked References",
  typeCl: "CL",
  typeDoc: "Doc",
  typeIssue: "Issue",
  typeOther: "Other",
  unlinkedEmpty: "No unlinked references",
  unlinkedTitle: "Unlinked References",
};

let root: Root;
let container: HTMLDivElement;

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

async function renderRefs(linked: readonly DocLinkedRefItem[], workspaceBase = "/en/workspace") {
  await act(async () => {
    root.render(
      createElement(DocReferences, {
        labels: LABELS,
        linked,
        linkedPending: false,
        loadingLabel: "Loading",
        unlinked: [],
        unlinkedPending: false,
        workspaceBase,
      }),
    );
  });
}

describe("DocReferences (RN-06)", () => {
  it("RN-06-01: renders exactly N linked-ref-item elements per source group", async () => {
    await renderRefs([
      { sourceType: "doc", sourceId: "doc_multi", sourceTitle: "Multi Source", contextSummary: "Ref 1", href: "/docs/doc_multi?block=b1" },
      { sourceType: "doc", sourceId: "doc_multi", sourceTitle: "Multi Source", contextSummary: "Ref 2", href: "/docs/doc_multi?block=b2" },
      { sourceType: "doc", sourceId: "doc_multi", sourceTitle: "Multi Source", contextSummary: "Ref 3", href: "/docs/doc_multi?block=b3" },
      { sourceType: "doc", sourceId: "doc_multi", sourceTitle: "Multi Source", contextSummary: "Ref 4", href: "/docs/doc_multi?block=b4" },
      { sourceType: "doc", sourceId: "doc_single", sourceTitle: "Single Source", contextSummary: "Only ref", href: "/docs/doc_single?block=s1" },
    ]);

    const groups = [...container.querySelectorAll('[data-mega-docs="linked-ref"]')];
    expect(groups).toHaveLength(2);
    expect(groups[0]!.querySelectorAll('[data-mega-docs="linked-ref-item"]')).toHaveLength(4);
    expect(groups[1]!.querySelectorAll('[data-mega-docs="linked-ref-item"]')).toHaveLength(1);
  });

  it("RN-06-02: renders distinct non-empty contextSummary and targetBlockSummary combinations per item without merging or misaligning", async () => {
    await renderRefs([
      {
        sourceType: "doc",
        sourceId: "doc_combos",
        sourceTitle: "Combos Source",
        contextSummary: "Context only alpha",
        href: "/docs/doc_combos?block=b1",
      },
      {
        sourceType: "doc",
        sourceId: "doc_combos",
        sourceTitle: "Combos Source",
        contextSummary: null,
        targetBlockId: "tgt1",
        targetBlockSummary: "Target only beta",
        href: "/docs/doc_combos?block=b2",
      },
      {
        sourceType: "doc",
        sourceId: "doc_combos",
        sourceTitle: "Combos Source",
        contextSummary: "Both context gamma",
        targetBlockId: "tgt2",
        targetBlockSummary: "Both target delta",
        href: "/docs/doc_combos?block=b3",
      },
      {
        sourceType: "doc",
        sourceId: "doc_combos",
        sourceTitle: "Combos Source",
        contextSummary: null,
        targetBlockId: "tgt3",
        targetBlockSummary: "",
        href: "/docs/doc_combos?block=b4",
      },
    ]);

    const items = [...container.querySelectorAll('[data-mega-docs="linked-ref-item"]')];
    expect(items).toHaveLength(4);

    const summarySets = items.map((el) =>
      [...el.querySelectorAll('[data-mega-docs="linked-ref-summary"]')].map((s) => s.textContent ?? "").sort(),
    );

    const hasExactSet = (expected: string[]) =>
      summarySets.some(
        (actual) => actual.length === expected.length && actual.every((val, idx) => val === expected[idx]),
      );

    expect(hasExactSet(["Context only alpha"])).toBe(true);
    expect(hasExactSet(["Target only beta"])).toBe(true);
    expect(hasExactSet(["Both context gamma", "Both target delta"].sort())).toBe(true);
    expect(hasExactSet([])).toBe(true);
  });

  it("RN-06-03: shows reference count in sup badge when a source references the doc multiple times", async () => {
    await renderRefs([
      { sourceType: "doc", sourceId: "doc_cnt", sourceTitle: "Repeated Doc", contextSummary: "One", href: "/docs/doc_cnt" },
      { sourceType: "doc", sourceId: "doc_cnt", sourceTitle: "Repeated Doc", contextSummary: "Two", href: "/docs/doc_cnt" },
      { sourceType: "doc", sourceId: "doc_cnt", sourceTitle: "Repeated Doc", contextSummary: "Three", href: "/docs/doc_cnt" },
    ]);

    const group = container.querySelector('[data-mega-docs="linked-ref"]');
    expect(group?.querySelector("sup")?.textContent).toBe("3");
  });

  it("RN-06-04: renders exactly one linked-ref-title link per source group even with multiple refs", async () => {
    await renderRefs([
      { sourceType: "doc", sourceId: "doc_title", sourceTitle: "Title Source", contextSummary: "Ref A", href: "/docs/doc_title?block=a" },
      { sourceType: "doc", sourceId: "doc_title", sourceTitle: "Title Source", contextSummary: "Ref B", href: "/docs/doc_title?block=b" },
      { sourceType: "issue", sourceId: "7", sourceTitle: "Issue Seven", contextSummary: "Issue ref", href: "/issues/7" },
    ]);

    const groups = [...container.querySelectorAll('[data-mega-docs="linked-ref"]')];
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(group.querySelectorAll('a[data-mega-docs="linked-ref-title"]')).toHaveLength(1);
    }
  });

  it("RN-06-05: doc source title link always points to workspaceBase + /docs/<encoded sourceId> without ?block= query", async () => {
    const sourceId = "doc a/b";
    await renderRefs([
      {
        sourceType: "doc",
        sourceId,
        sourceTitle: "Doc With Block Hrefs",
        contextSummary: "First block",
        href: `/docs/${encodeURIComponent(sourceId)}?block=a`,
      },
      {
        sourceType: "doc",
        sourceId,
        sourceTitle: "Doc With Block Hrefs",
        contextSummary: "Second block",
        href: `/docs/${encodeURIComponent(sourceId)}?block=b`,
      },
    ]);

    const titleLink = container.querySelector('a[data-mega-docs="linked-ref-title"]');
    expect(titleLink?.getAttribute("href")).toBe(`/en/workspace/docs/${encodeURIComponent(sourceId)}`);
  });

  it("RN-06-06: non-doc source title links use workspaceBase + item.href preserving fragments verbatim", async () => {
    await renderRefs([
      {
        sourceType: "issue",
        sourceId: "7",
        sourceTitle: "Issue 7",
        contextSummary: "Issue body ref",
        href: "/issues/7",
      },
      {
        sourceType: "doc_comment",
        sourceId: "c1",
        sourceTitle: "Commented Doc",
        contextSummary: "Comment ref",
        href: "/docs/doc_parent#comment-c1",
      },
    ]);

    const titleLinks = [...container.querySelectorAll('a[data-mega-docs="linked-ref-title"]')];
    expect(titleLinks).toHaveLength(2);
    expect(titleLinks[0]!.getAttribute("href")).toBe("/en/workspace/issues/7");
    expect(titleLinks[1]!.getAttribute("href")).toBe("/en/workspace/docs/doc_parent#comment-c1");
  });

  it("RN-06-08: omits sup badge when a source references the doc only once", async () => {
    await renderRefs([
      { sourceType: "doc", sourceId: "doc_once", sourceTitle: "Once Source", contextSummary: "Single ref", href: "/docs/doc_once" },
    ]);

    const group = container.querySelector('[data-mega-docs="linked-ref"]');
    expect(group?.querySelectorAll("sup")).toHaveLength(0);
  });
});
