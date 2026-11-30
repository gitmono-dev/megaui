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

function computeAccessibleName(el: HTMLElement): string {
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const parts = labelledBy
      .trim()
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" ");
  }
  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel && ariaLabel.trim().length > 0) return ariaLabel.trim();
  const collect = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (node instanceof HTMLElement) {
      if (node.getAttribute("aria-hidden") === "true" || node.hidden || node.style.display === "none") return "";
      const childAria = node.getAttribute("aria-label");
      if (childAria && childAria.trim().length > 0) return childAria;
      return [...node.childNodes].map(collect).join("");
    }
    return "";
  };
  const fromContent = collect(el).replace(/\s+/g, " ").trim();
  if (fromContent.length > 0) return fromContent;
  return el.getAttribute("title")?.trim() ?? "";
}

function isElementVisible(el: HTMLElement): boolean {
  let current: HTMLElement | null = el;
  while (current) {
    if (current.hidden || current.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
    current = current.parentElement;
  }
  return true;
}

describe("DocReferences (RN-37)", () => {
  it("RN-37-01: renders unique linked-ref-item-link per ref with exact href and wraps all non-empty summaries inside the link", async () => {
    await renderRefs([
      {
        sourceType: "doc",
        sourceId: "doc_grp",
        sourceTitle: "Grouped Source",
        sourceBlockId: "b1",
        contextSummary: "Dual context alpha",
        targetBlockId: "t1",
        targetBlockSummary: "Dual target beta",
        href: "/docs/doc_grp?block=b1",
      },
      {
        sourceType: "doc",
        sourceId: "doc_grp",
        sourceTitle: "Grouped Source",
        sourceBlockId: "b2",
        contextSummary: "Context only gamma",
        href: "/docs/doc_grp?block=b2",
      },
      {
        sourceType: "doc",
        sourceId: "doc_noblock",
        sourceTitle: "Fallback Doc Source",
        contextSummary: "Doc level summary",
        href: "/docs/doc_noblock",
      },
      {
        sourceType: "doc_comment",
        sourceId: "c1",
        sourceTitle: "Commented Doc",
        contextSummary: "Comment quote",
        href: "/docs/doc_parent#comment-c1",
      },
      {
        sourceType: "issue",
        sourceId: "7",
        sourceTitle: "Issue 7",
        contextSummary: "Issue summary",
        href: "/issues/7",
      },
      {
        sourceType: "doc",
        sourceId: "doc_legacy_tgt",
        sourceTitle: "Unrelated Legacy Source Title",
        sourceBlockId: "b6",
        contextSummary: null,
        targetBlockId: "t6",
        targetBlockSummary: "Distinct Target Block Summary RN3701",
        href: "/docs/doc_legacy_tgt?block=b6",
      },
    ]);

    const items = [...container.querySelectorAll<HTMLElement>('[data-mega-docs="linked-ref-item"]')];
    expect(items).toHaveLength(6);

    const expectedHrefs = [
      "/en/workspace/docs/doc_grp?block=b1",
      "/en/workspace/docs/doc_grp?block=b2",
      "/en/workspace/docs/doc_noblock",
      "/en/workspace/docs/doc_parent#comment-c1",
      "/en/workspace/issues/7",
      "/en/workspace/docs/doc_legacy_tgt?block=b6",
    ];

    const links = items.map((item, idx) => {
      const found = item.querySelectorAll<HTMLAnchorElement>('a[data-mega-docs="linked-ref-item-link"]');
      expect(found).toHaveLength(1);
      expect(found[0]!.getAttribute("href")).toBe(expectedHrefs[idx]);
      return found[0]!;
    });

    // (1) Dual summary inside same link
    expect(links[0]!.textContent ?? "").toContain("Dual context alpha");
    expect(links[0]!.textContent ?? "").toContain("Dual target beta");

    // (2) Context-only summary inside link
    expect(links[1]!.textContent ?? "").toContain("Context only gamma");

    // (6) Legacy targetBlockSummary-only item: visible, visible text, accessible name
    expect(isElementVisible(links[5]!)).toBe(true);
    expect(links[5]!.textContent ?? "").toContain("Distinct Target Block Summary RN3701");
    expect(computeAccessibleName(links[5]!)).toContain("Distinct Target Block Summary RN3701");
  });

  it("RN-37-02: renders linked-ref-path breadcrumbs before summaries for non-empty sourcePath and omits when empty or absent", async () => {
    await renderRefs([
      {
        sourceType: "doc",
        sourceId: "doc_paths",
        sourceTitle: "Paths Doc",
        sourceBlockId: "p1",
        sourcePath: ["Top Alpha", "Mid Alpha"],
        contextSummary: "Alpha ref",
        href: "/docs/doc_paths?block=p1",
      },
      {
        sourceType: "doc",
        sourceId: "doc_paths",
        sourceTitle: "Paths Doc",
        sourceBlockId: "p2",
        sourcePath: ["Top Beta", "Mid Beta", "Leaf Parent Beta"],
        contextSummary: "Beta ref",
        href: "/docs/doc_paths?block=p2",
      },
      {
        sourceType: "doc",
        sourceId: "doc_paths",
        sourceTitle: "Paths Doc",
        sourceBlockId: "p3",
        sourcePath: [],
        contextSummary: "Root ref",
        href: "/docs/doc_paths?block=p3",
      },
      {
        sourceType: "doc",
        sourceId: "doc_paths",
        sourceTitle: "Paths Doc",
        contextSummary: "No path field",
        href: "/docs/doc_paths",
      },
    ]);

    const items = [...container.querySelectorAll<HTMLElement>('[data-mega-docs="linked-ref-item"]')];
    expect(items).toHaveLength(4);

    // Item 0: non-empty sourcePath before summary
    const path0 = items[0]!.querySelector<HTMLElement>('[data-mega-docs="linked-ref-path"]');
    const sum0 = items[0]!.querySelector<HTMLElement>('[data-mega-docs="linked-ref-summary"]');
    expect(path0).not.toBeNull();
    expect(sum0).not.toBeNull();
    expect(Boolean(path0!.compareDocumentPosition(sum0!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(
      [...path0!.querySelectorAll("span:not([aria-hidden='true'])")].map((s) => s.textContent),
    ).toEqual(["Top Alpha", "Mid Alpha"]);

    // Item 1: distinct non-empty sourcePath before summary
    const path1 = items[1]!.querySelector<HTMLElement>('[data-mega-docs="linked-ref-path"]');
    const sum1 = items[1]!.querySelector<HTMLElement>('[data-mega-docs="linked-ref-summary"]');
    expect(path1).not.toBeNull();
    expect(sum1).not.toBeNull();
    expect(Boolean(path1!.compareDocumentPosition(sum1!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(
      [...path1!.querySelectorAll("span:not([aria-hidden='true'])")].map((s) => s.textContent),
    ).toEqual(["Top Beta", "Mid Beta", "Leaf Parent Beta"]);

    // Item 2: empty sourcePath => no breadcrumb
    expect(items[2]!.querySelectorAll('[data-mega-docs="linked-ref-path"]')).toHaveLength(0);

    // Item 3: absent sourcePath => no breadcrumb
    expect(items[3]!.querySelectorAll('[data-mega-docs="linked-ref-path"]')).toHaveLength(0);
  });

  it("RN-37-03: falls back to sourceTitle for visible text and accessible name when both summaries are empty (with or without sourcePath)", async () => {
    await renderRefs([
      {
        sourceType: "doc",
        sourceId: "doc_empty_blk",
        sourceTitle: "Empty With Block Title",
        sourceBlockId: "eb1",
        sourcePath: [],
        contextSummary: null,
        targetBlockSummary: "",
        href: "/docs/doc_empty_blk?block=eb1",
      },
      {
        sourceType: "doc",
        sourceId: "doc_empty_old",
        sourceTitle: "Legacy Empty Source Title",
        contextSummary: null,
        href: "/docs/doc_empty_old",
      },
      {
        sourceType: "doc",
        sourceId: "doc_empty_old",
        sourceTitle: "Legacy Empty Source Title",
        contextSummary: "",
        targetBlockSummary: "",
        href: "/docs/doc_empty_old",
      },
      {
        sourceType: "doc",
        sourceId: "doc_path_only",
        sourceTitle: "Path Only Fallback Title",
        sourceBlockId: "ep1",
        sourcePath: ["根祖先", "父祖先"],
        contextSummary: null,
        targetBlockSummary: "",
        href: "/docs/doc_path_only?block=ep1",
      },
    ]);

    const items = [...container.querySelectorAll<HTMLElement>('[data-mega-docs="linked-ref-item"]')];
    expect(items).toHaveLength(4);

    // (1) 3 items with empty path & empty summaries: strict visible text and accessible name === sourceTitle
    const expectedEmptyTitles = [
      "Empty With Block Title",
      "Legacy Empty Source Title",
      "Legacy Empty Source Title",
    ];
    for (let i = 0; i < 3; i += 1) {
      const link = items[i]!.querySelector<HTMLAnchorElement>('a[data-mega-docs="linked-ref-item-link"]');
      expect(link).not.toBeNull();
      expect(link!.textContent?.trim()).toBe(expectedEmptyTitles[i]);
      expect(computeAccessibleName(link!)).toBe(expectedEmptyTitles[i]);
    }

    // (2) 1 item with non-empty sourcePath & empty summaries: breadcrumb + visible text + accessible name
    const pathEl = items[3]!.querySelector<HTMLElement>('[data-mega-docs="linked-ref-path"]');
    expect(pathEl).not.toBeNull();
    expect(
      [...pathEl!.querySelectorAll("span:not([aria-hidden='true'])")].map((s) => s.textContent),
    ).toEqual(["根祖先", "父祖先"]);
    const pathOnlyLink = items[3]!.querySelector<HTMLAnchorElement>('a[data-mega-docs="linked-ref-item-link"]');
    expect(pathOnlyLink).not.toBeNull();
    expect(pathOnlyLink!.textContent?.trim()).toBe("Path Only Fallback Title");
    expect(computeAccessibleName(pathOnlyLink!)).toBe("Path Only Fallback Title");
  });
});
