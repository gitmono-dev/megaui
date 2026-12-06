import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { mintSessionCookies } from "./helpers/session";

const e2eOrigin = new URL(process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3000").origin;
const csrfHeaders = { Origin: e2eOrigin };
const repoRoot = path.resolve(__dirname, "../../../..");

// Valid 1x1 transparent PNG so external image URLs never require internet access.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const text = (value: string, format = 0) => ({
  detail: 0,
  format,
  mode: "normal",
  style: "",
  text: value,
  type: "text",
  version: 1,
});

const macro = (value: "{{[[TODO]]}}" | "{{[[DONE]]}}") => ({
  text: value,
  type: "mega-roam-macro",
  version: 1,
});

const megaBlock = (
  blockId: string,
  children: readonly object[],
  options: {
    variant?: "text" | "todo";
    listKind?: "ordered" | "bullet" | null;
    todoChecked?: boolean;
    collapsed?: boolean;
  } = {},
) => ({
  blockId,
  children,
  collapsed: options.collapsed ?? false,
  direction: null,
  format: "",
  indent: 0,
  ...(options.listKind ? { listKind: options.listKind } : {}),
  ...(options.variant === "todo" ? { todoChecked: options.todoChecked ?? false } : {}),
  type: "mega-block",
  variant: options.variant ?? "text",
  version: 1,
});

const codeBlock = (blockId: string, value: string) => ({
  blockId,
  children: [text(value)],
  direction: null,
  format: "",
  indent: 0,
  language: "",
  type: "mega-code-block",
  version: 1,
});

const hrBlock = (blockId: string) => ({
  blockId,
  children: [],
  direction: null,
  format: "",
  indent: 0,
  type: "mega-hr-block",
  version: 1,
});

const legacyTableBlock = (blockId: string) => ({
  blockId,
  children: [
    {
      children: [
        {
          children: [
            {
              backgroundColor: null,
              children: [
                {
                  children: [text("Cell")],
                  direction: null,
                  format: "",
                  indent: 0,
                  textFormat: 0,
                  textStyle: "",
                  type: "paragraph",
                  version: 1,
                },
              ],
              colSpan: 1,
              direction: null,
              format: "",
              headerState: 0,
              indent: 0,
              rowSpan: 1,
              type: "tablecell",
              version: 1,
            },
          ],
          direction: null,
          format: "",
          indent: 0,
          type: "tablerow",
          version: 1,
        },
      ],
      direction: null,
      format: "",
      indent: 0,
      type: "table",
      version: 1,
    },
  ],
  direction: null,
  format: "",
  indent: 0,
  type: "mega-table-block",
  version: 1,
});

const outlineTableProjection = (blockId: string, sourceBlockId: string) => ({
  blockId,
  sourceBlockId,
  type: "mega-outline-table",
  version: 1,
});

const imageNode = (url: string) => ({
  text: `![pic](${url})`,
  type: "mega-image",
  version: 1,
});

const docBody = (children: readonly object[]) =>
  JSON.stringify({
    root: { children, direction: null, format: "", indent: 0, type: "root", version: 1 },
  });

function nineCaseOrderedBody(): string {
  return docBody([
    // Case 1: 3 consecutive ordered items (1, 2, 3)
    megaBlock("ordRun100001", [text("Run item one")], { listKind: "ordered" }),
    megaBlock("ordRun200001", [text("Run item two")], { listKind: "ordered" }),
    megaBlock("ordRun300001", [text("Run item three")], { listKind: "ordered" }),
    // Case 2: interrupted by plain block -> restarts at 1
    megaBlock("brkPlain0001", [text("Plain break")]),
    megaBlock("ordAftPlain1", [text("After plain")], { listKind: "ordered" }),
    // Case 3: interrupted by bullet block -> restarts at 1
    megaBlock("brkBullet001", [text("Bullet break")], { listKind: "bullet" }),
    megaBlock("ordAftBullt1", [text("After bullet")], { listKind: "ordered" }),
    // Case 4: interrupted by code block -> restarts at 1
    codeBlock("brkCode00001", "code break"),
    megaBlock("ordAftCode01", [text("After code")], { listKind: "ordered" }),
    // Case 5: interrupted by divider -> restarts at 1
    hrBlock("brkHr0000001"),
    megaBlock("ordAftHr0001", [text("After divider")], { listKind: "ordered" }),
    // Case 6: interrupted by legacy mega-table-block -> restarts at 1
    legacyTableBlock("brkLegTbl001"),
    megaBlock("ordAftLegTb1", [text("After legacy table")], { listKind: "ordered" }),
    // Case 7: interrupted by orphaned mega-outline-table -> restarts at 1
    outlineTableProjection("brkProjTb001", "missingSrc01"),
    megaBlock("ordAftProjT1", [text("After table projection")], { listKind: "ordered" }),
    // Case 8: parent own text + image between two ordered children does NOT interrupt (1, 2)
    megaBlock("parentInl001", [
      text("Parent lead"),
      megaBlock("ordInl100001", [text("Child before inline")], { listKind: "ordered" }),
      text("Parent middle "),
      imageNode("https://example.com/ordered-inline.png"),
      megaBlock("ordInl200001", [text("Child after inline")], { listKind: "ordered" }),
    ]),
    // Case 9: independent nested levels (level 1: 1, 2; level 2: 1, 2; level 3: 1, 2)
    megaBlock(
      "ordLvl1A0001",
      [
        text("Level 1 A"),
        megaBlock(
          "ordLvl2A0001",
          [
            text("Level 2 A"),
            megaBlock("ordLvl3A0001", [text("Level 3 A")], { listKind: "ordered" }),
            megaBlock("ordLvl3B0001", [text("Level 3 B")], { listKind: "ordered" }),
          ],
          { listKind: "ordered" },
        ),
        megaBlock("ordLvl2B0001", [text("Level 2 B")], { listKind: "ordered" }),
      ],
      { listKind: "ordered" },
    ),
    megaBlock("ordLvl1B0001", [text("Level 1 B")], { listKind: "ordered" }),
  ]);
}

const NINE_CASE_EXPECTATIONS: ReadonlyArray<readonly [string, number]> = [
  ["ordRun100001", 1],
  ["ordRun200001", 2],
  ["ordRun300001", 3],
  ["ordAftPlain1", 1],
  ["ordAftBullt1", 1],
  ["ordAftCode01", 1],
  ["ordAftHr0001", 1],
  ["ordAftLegTb1", 1],
  ["ordAftProjT1", 1],
  ["ordInl100001", 1],
  ["ordInl200001", 2],
  ["ordLvl1A0001", 1],
  ["ordLvl2A0001", 1],
  ["ordLvl3A0001", 1],
  ["ordLvl3B0001", 2],
  ["ordLvl2B0001", 2],
  ["ordLvl1B0001", 2],
];

async function createSeededDoc(page: Page, titlePrefix: string, body: string): Promise<string> {
  await page.context().addCookies(mintSessionCookies().cookies);
  const response = await page.request.post("/api/mega/docs", {
    headers: csrfHeaders,
    data: { title: `${titlePrefix} ${Date.now()} ${Math.random().toString(36).slice(2, 7)}`, body },
  });
  if (!response.ok()) {
    throw new Error(`createDoc failed (${response.status()}): ${await response.text()}`);
  }
  const { data } = (await response.json()) as { data: { id: string } };
  return data.id;
}

async function deleteDoc(page: Page, docId: string): Promise<void> {
  await page.goto("/en/workspace/docs");
  const deleted = await page.request.post(`/api/mega/docs/${docId}/delete`, { headers: csrfHeaders });
  expect(deleted.ok()).toBe(true);
}

async function expectEditorOrderedIndex(scope: Locator, blockId: string, expected: number): Promise<void> {
  const block = scope.locator(`[data-mega-block][data-block-id="${blockId}"]`);
  await expect(block).toHaveAttribute("data-list-index", String(expected));
  const marker = scope.locator(`[data-mega-content="list-index"][data-block-id="${blockId}"]`);
  await expect(marker).toBeVisible();
  await expect(marker).toHaveText(`${expected}.`);
  const box = await marker.boundingBox();
  expect(box && box.width > 0 && box.height > 0).toBe(true);
}

async function expectReaderOrderedIndex(reader: Locator, blockId: string, expected: number): Promise<void> {
  const block = reader.locator(`[data-mega-block][data-block-id="${blockId}"]`);
  await expect(block).toBeVisible();
  const box = await block.boundingBox();
  expect(box && box.width > 0 && box.height > 0).toBe(true);
  await expect(block).toHaveAttribute("data-list-index", String(expected));
  const before = await block.evaluate((element) => {
    const style = getComputedStyle(element, "::before");
    return {
      content: style.content,
      display: style.display,
      visibility: style.visibility,
    };
  });
  expect(before.content === `"${expected}. "` || before.content === `attr(data-list-index) ". "`).toBe(true);
  expect(before.display).not.toBe("none");
  expect(before.visibility).toBe("visible");
}

async function placeCaretAtOwnTextEnd(block: Locator): Promise<void> {
  await block.evaluate((element) => {
    const ownText = [...element.children].find(
      (child) => child instanceof HTMLElement && child.dataset.lexicalText === "true",
    );
    const textNode = ownText?.firstChild;
    if (!ownText || !textNode) throw new Error("Missing own text node");
    const editable = element.closest("[contenteditable='true']");
    if (editable instanceof HTMLElement) editable.focus();
    const len = textNode.textContent?.length ?? 0;
    const range = document.createRange();
    range.setStart(textNode, len);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await expect
    .poll(() =>
      block.evaluate((element) => {
        const selection = document.getSelection();
        const ownText = [...element.children].find(
          (child) => child instanceof HTMLElement && child.dataset.lexicalText === "true",
        );
        return Boolean(
          selection?.isCollapsed &&
            ownText &&
            selection.anchorNode &&
            ownText.contains(selection.anchorNode),
        );
      }),
    )
    .toBe(true);
}

test.describe("workspace docs ordered list display (RN-05)", () => {
  test("RN-05-01 displays data-list-index and visible indices across all 9 editor continuity cases", async ({ page }) => {
    await page.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }),
    );
    const docId = await createSeededDoc(page, "RN05 editor 9 cases", nineCaseOrderedBody());
    try {
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });
      for (const [blockId, index] of NINE_CASE_EXPECTATIONS) {
        await expectEditorOrderedIndex(editor, blockId, index);
      }
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-05-02 displays visible host, data-list-index, and ::before index across all 9 reader cases", async ({ page }) => {
    await page.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }),
    );
    const docId = await createSeededDoc(page, "RN05 reader 9 cases", nineCaseOrderedBody());
    try {
      await page.goto(`/en/workspace/docs/${docId}?v=1`);
      const reader = page.locator('[data-mega-content="reader"]');
      await expect(reader).toBeVisible({ timeout: 20_000 });
      for (const [blockId, index] of NINE_CASE_EXPECTATIONS) {
        await expectReaderOrderedIndex(reader, blockId, index);
      }
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-05-03 keeps index 2 across normal view, focused view, exit focus, and writable sidebar", async ({ page }) => {
    const body = docBody([
      megaBlock("ordFoc100001", [text("First item")], { listKind: "ordered" }),
      megaBlock(
        "ordFoc200001",
        [text("Second item"), megaBlock("ordFocChild1", [text("Nested child")])],
        { listKind: "ordered" },
      ),
    ]);
    const docId = await createSeededDoc(page, "RN05 focus sidebar", body);
    try {
      // 1. Normal view
      await page.goto(`/en/workspace/docs/${docId}`);
      const main = page.locator('[data-mega-docs="editor"]');
      await expect(main).toBeVisible({ timeout: 20_000 });
      await expectEditorOrderedIndex(main, "ordFoc200001", 2);

      // 2. Focused view (?block=ordFoc200001)
      await page.goto(`/en/workspace/docs/${docId}?block=ordFoc200001`);
      await expect(main).toHaveAttribute("data-mega-block-focus", "ordFoc200001");
      await expectEditorOrderedIndex(main, "ordFoc200001", 2);

      // 3. Exit focus -> still index 2
      const targetRow = main.locator('[data-mega-block][data-block-id="ordFoc200001"]');
      await placeCaretAtOwnTextEnd(targetRow);
      await page.keyboard.press("Escape");
      await expect(main).not.toHaveAttribute("data-mega-block-focus");
      await expectEditorOrderedIndex(main, "ordFoc200001", 2);

      // 4. Open second item in writable sidebar -> sidebar shows index 2
      await main.locator('[data-mega-block][data-block-id="ordFoc200001"] > [data-lexical-text="true"]').click({ button: "right" });
      await page.getByRole("menuitem", { name: "Open in sidebar" }).click();
      const sidebar = page.getByRole("complementary", { name: "Block sidebar" });
      await expect(sidebar.locator('[data-mega-content="outliner"]')).toHaveAttribute("data-mega-block-focus", "ordFoc200001");
      await expectEditorOrderedIndex(sidebar, "ordFoc200001", 2);
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-05-04 shows version 1 numbering on ?v=1 when current version has a different order", async ({ page }) => {
    const v1Body = docBody([
      megaBlock("ordVerA00001", [text("Version item A")], { listKind: "ordered" }),
      megaBlock("ordVerB00001", [text("Version item B")], { listKind: "ordered" }),
    ]);
    const v2Body = docBody([
      megaBlock("ordVerB00001", [text("Version item B")], { listKind: "ordered" }),
      megaBlock("ordVerA00001", [text("Version item A")], { listKind: "ordered" }),
    ]);
    const docId = await createSeededDoc(page, "RN05 snapshot v1", v1Body);
    try {
      const saved = await page.request.post(`/api/mega/docs/${docId}/save`, {
        headers: csrfHeaders,
        data: { body: v2Body, summary: "Reordered current version", expectedBotWriteEpoch: 1 },
      });
      expect(saved.ok()).toBe(true);

      await page.goto(`/en/workspace/docs/${docId}?v=1`);
      const reader = page.locator('[data-mega-content="reader"]');
      await expect(reader).toBeVisible({ timeout: 20_000 });
      await expectReaderOrderedIndex(reader, "ordVerA00001", 1);
      await expectReaderOrderedIndex(reader, "ordVerB00001", 2);
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-05-05 clicking checkbox on an ordered DONE block switches to TODO and preserves index", async ({ page }) => {
    const body = docBody([
      megaBlock("ordTodo10001", [text("First ordered")], { listKind: "ordered" }),
      megaBlock("ordDone00001", [macro("{{[[DONE]]}}"), text("Finished task")], {
        listKind: "ordered",
      }),
    ]);
    const docId = await createSeededDoc(page, "RN05 ordered done checkbox", body);
    try {
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });
      const doneBlock = editor.locator('[data-mega-block="todo"][data-block-id="ordDone00001"]');
      await expect(doneBlock).toHaveAttribute("data-todo-checked", "true");
      await expectEditorOrderedIndex(editor, "ordDone00001", 2);

      const checkbox = editor.locator('[data-mega-content="todo-check"][data-block-id="ordDone00001"]');
      await expect(checkbox).toBeVisible();
      await checkbox.click();

      await expect(doneBlock).toHaveAttribute("data-todo-checked", "false");
      await expect(checkbox).toHaveAttribute("aria-pressed", "false");
      await expectEditorOrderedIndex(editor, "ordDone00001", 2);
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-05-06 recomputes indices live on Alt+ArrowUp reorder and table insert/delete without reload", async ({ page }) => {
    const body = docBody([
      megaBlock("dynA10000001", [text("Group1 A")], { listKind: "ordered" }),
      megaBlock("dynB10000001", [text("Group1 B")], { listKind: "ordered" }),
      megaBlock("dynC10000001", [text("Group1 C")], { listKind: "ordered" }),
      megaBlock("dynSep000001", [text("Separator")]),
      megaBlock("dynA20000001", [text("Group2 A")], { listKind: "ordered" }),
      megaBlock("dynB20000001", [text("Group2 B")], { listKind: "ordered" }),
    ]);
    const docId = await createSeededDoc(page, "RN05 dynamic reorder table", body);
    try {
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });

      // Action 1: move B1 above A1 with Alt+ArrowUp -> B1=1, A1=2, C1=3
      await placeCaretAtOwnTextEnd(editor.locator('[data-mega-block][data-block-id="dynB10000001"]'));
      await page.keyboard.press("Alt+ArrowUp");
      await expectEditorOrderedIndex(editor, "dynB10000001", 1);
      await expectEditorOrderedIndex(editor, "dynA10000001", 2);
      await expectEditorOrderedIndex(editor, "dynC10000001", 3);

      // Action 2: insert table via `/` on A2 -> B2 immediately becomes 1
      await expectEditorOrderedIndex(editor, "dynB20000001", 2);
      await placeCaretAtOwnTextEnd(editor.locator('[data-mega-block][data-block-id="dynA20000001"]'));
      await page.keyboard.type(" /");
      const menu = page.locator('[data-mega-content="quick-command-menu"]');
      await expect(menu).toBeVisible();
      await menu.getByRole("option", { name: "Table", exact: true }).click();
      await expect(editor.locator("[data-mega-outline-table]")).toHaveCount(1);
      await expectEditorOrderedIndex(editor, "dynB20000001", 1);

      // Action 3: delete the inserted table -> B2 immediately returns to 2
      const deleteButton = page.getByRole("button", { name: "Delete table" });
      await expect(deleteButton).toBeVisible();
      await deleteButton.click();
      await expect(editor.locator("[data-mega-outline-table]")).toHaveCount(0);
      await expectEditorOrderedIndex(editor, "dynB20000001", 2);
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-05-09 displays legacy $insertNestedMegaListItem ordered items and saves without writing index", async ({ page }) => {
    const generatedRaw = execFileSync(
      "pnpm",
      ["exec", "tsx", "packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts"],
      { cwd: repoRoot, encoding: "utf8" },
    ).trim();

    type SerializedText = { text: string; type: string };
    type SerializedBlock = { blockId: string; children: Array<SerializedText | SerializedBlock>; listKind?: string };
    type SerializedDoc = { root: { children: SerializedBlock[] } };

    const initialDoc = JSON.parse(generatedRaw) as SerializedDoc;
    const parent = initialDoc.root.children[0];
    const item2 = parent?.children[2] as SerializedBlock | undefined;
    if (!parent || !item2?.blockId) {
      throw new Error("Expected legacy generator to emit parent with two ordered children");
    }

    const expectedDoc = JSON.parse(generatedRaw) as SerializedDoc;
    const suffix = "唯一标记";
    const expectedItem2Text = (expectedDoc.root.children[0]?.children[2] as SerializedBlock | undefined)
      ?.children[0] as SerializedText | undefined;
    if (!expectedItem2Text) throw new Error("Expected literal text node on second ordered child");
    expectedItem2Text.text = `${expectedItem2Text.text}${suffix}`;

    const docId = await createSeededDoc(page, "RN05 legacy ordered list", generatedRaw);
    try {
      const savedBodies: unknown[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().includes(`/api/mega/docs/${docId}/save`)) {
          try {
            const payload = JSON.parse(request.postData() ?? "{}") as { body?: string };
            if (payload.body) savedBodies.push(JSON.parse(payload.body));
          } catch {
            // ignore non-JSON payloads
          }
        }
      });

      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });

      // 1. Second item displays index 2
      await expectEditorOrderedIndex(editor, item2.blockId, 2);
      // 2. Second item preserves literal "1. "
      const item2Block = editor.locator(`[data-mega-block][data-block-id="${item2.blockId}"]`);
      await expect(item2Block).toHaveText("1. ");

      // 3. Type unique suffix at end of item 2 and verify saved body matches expectedDoc verbatim
      await placeCaretAtOwnTextEnd(item2Block);
      await page.keyboard.type(suffix);
      await expect(item2Block).toHaveText(`1. ${suffix}`);

      let matchedBody: unknown = null;
      await expect
        .poll(
          () => {
            matchedBody = savedBodies.find((body) => JSON.stringify(body).includes(suffix)) ?? null;
            return matchedBody !== null;
          },
          { timeout: 15_000 },
        )
        .toBe(true);
      expect(matchedBody).toEqual(expectedDoc);
    } finally {
      await deleteDoc(page, docId);
    }
  });
});

const pageRef = (targetId: string, targetTitle: string) => ({
  ref: { kind: "doc", targetId, targetTitle },
  type: "mega-ref",
  version: 1,
});

type SerializedTreeNode = {
  blockId?: string;
  children?: SerializedTreeNode[];
  format?: number | string;
  listKind?: string;
  ref?: { kind?: string; targetId?: string; targetTitle?: string };
  text?: string;
  type?: string;
};

function findSerializedBlock(nodes: readonly SerializedTreeNode[], blockId: string): SerializedTreeNode | null {
  for (const node of nodes) {
    if (node.blockId === blockId) return node;
    if (node.children) {
      const nested = findSerializedBlock(node.children, blockId);
      if (nested) return nested;
    }
  }
  return null;
}

function attachSaveCollector(page: Page, docId: string): Array<{ root?: { children?: SerializedTreeNode[] } }> {
  const saved: Array<{ root?: { children?: SerializedTreeNode[] } }> = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes(`/api/mega/docs/${docId}/save`)) {
      try {
        const payload = JSON.parse(request.postData() ?? "{}") as { body?: string };
        if (payload.body) {
          saved.push(JSON.parse(payload.body) as { root?: { children?: SerializedTreeNode[] } });
        }
      } catch {
        // ignore non-JSON payloads
      }
    }
  });
  return saved;
}

async function selectOwnTextRange(
  block: Locator,
  startOffset: number,
  endOffset = startOffset,
  textMatcher?: string,
): Promise<void> {
  await block.evaluate(
    (element, args) => {
      const textSpans = [...element.children].filter(
        (child): child is HTMLElement => child instanceof HTMLElement && child.dataset.lexicalText === "true",
      );
      const targetSpan = args.textMatcher !== undefined
        ? textSpans.find((span) => span.textContent === args.textMatcher)
        : textSpans[0];
      const textNode = targetSpan?.firstChild;
      if (!targetSpan || !textNode) throw new Error(`Missing target text span (${String(args.textMatcher)})`);
      const editable = element.closest("[contenteditable='true']");
      if (editable instanceof HTMLElement) editable.focus();
      const range = document.createRange();
      range.setStart(textNode, args.startOffset);
      range.setEnd(textNode, args.endOffset);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    },
    { startOffset, endOffset, textMatcher },
  );
  await expect
    .poll(() =>
      block.evaluate(
        (element, args) => {
          const selection = document.getSelection();
          return Boolean(
            selection &&
              selection.rangeCount > 0 &&
              element.contains(selection.anchorNode) &&
              selection.anchorOffset === args.startOffset &&
              selection.focusOffset === args.endOffset,
          );
        },
        { startOffset, endOffset },
      ),
    )
    .toBe(true);
}

function rn41BlockABody(): string {
  return docBody([
    megaBlock("rn41blkA0001", [text("abc"), text("粗体", 1), pageRef("doc-guide", "指南")]),
    megaBlock("rn41blkB0001", [text("第二项")], { listKind: "ordered" }),
  ]);
}

test.describe("workspace docs ordered list input and keyboard editing (RN-41)", () => {
  test("RN-41-01 typing 1. and Space at block start converts block A to ordered, keeps inline content, and updates A/B indices", async ({ page }) => {
    const docId = await createSeededDoc(page, "RN41-01 prefix", rn41BlockABody());
    try {
      const saved = attachSaveCollector(page, docId);
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });
      await expectEditorOrderedIndex(editor, "rn41blkB0001", 1);

      const blockA = editor.locator('[data-mega-block][data-block-id="rn41blkA0001"]');
      await selectOwnTextRange(blockA, 0, 0, "abc");
      await page.keyboard.type("1.");
      await page.keyboard.press("Space");

      await expectEditorOrderedIndex(editor, "rn41blkA0001", 1);
      await expectEditorOrderedIndex(editor, "rn41blkB0001", 2);

      let savedBlockA: SerializedTreeNode | null = null;
      await expect
        .poll(
          () => {
            for (let i = saved.length - 1; i >= 0; i -= 1) {
              const candidate = findSerializedBlock(saved[i]?.root?.children ?? [], "rn41blkA0001");
              if (candidate?.listKind === "ordered") {
                savedBlockA = candidate;
                return true;
              }
            }
            return false;
          },
          { timeout: 15_000 },
        )
        .toBe(true);

      expect(savedBlockA).toMatchObject({
        blockId: "rn41blkA0001",
        listKind: "ordered",
        children: [
          { type: "text", text: "abc", format: 0 },
          { type: "text", text: "粗体", format: 1 },
          { type: "mega-ref", ref: { kind: "doc", targetId: "doc-guide", targetTitle: "指南" } },
        ],
      });
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-41-02 Space does not convert non-start, split, tail, ranged, inline-code, or nested-code 1. cases", async ({ page }) => {
    const body = docBody([
      // 1. "1." after a ref node (not true block start)
      megaBlock("negAftRef001", [pageRef("doc-r1", "R1"), text("1.")]),
      // 2. "1" and "." separated by a ref node
      megaBlock("negSplit0001", [text("1"), pageRef("doc-r2", "R2"), text(".")]),
      // 3. "1.abc" with caret at end
      megaBlock("negEnd000001", [text("1.abc")]),
      // 4. "1.abc" selecting "abc" (Space replaces selection)
      megaBlock("negRange0001", [text("1.abc")]),
      // 5. "1" has inline code format, "." is plain text
      megaBlock("negCode10001", [text("1", 16), text(".")]),
      // 6. "1" is plain text, "." has inline code format
      megaBlock("negCodeDot01", [text("1"), text(".", 16)]),
      // 7. Outer block text is "1.", typing "1." + Space inside nested code block
      megaBlock("negOuter0001", [text("1."), codeBlock("negInnerCd01", "x")]),
    ]);
    const docId = await createSeededDoc(page, "RN41-02 negative space cases", body);
    try {
      const saved = attachSaveCollector(page, docId);
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });

      // 1. After ref
      await selectOwnTextRange(editor.locator('[data-block-id="negAftRef001"]'), 2, 2, "1.");
      await page.keyboard.press("Space");

      // 2. Split by ref
      await selectOwnTextRange(editor.locator('[data-block-id="negSplit0001"]'), 1, 1, ".");
      await page.keyboard.press("Space");

      // 3. "1.abc" at end
      await selectOwnTextRange(editor.locator('[data-block-id="negEnd000001"]'), 5, 5, "1.abc");
      await page.keyboard.press("Space");

      // 4. "1.abc" selecting "abc" (offsets 2..5)
      await selectOwnTextRange(editor.locator('[data-block-id="negRange0001"]'), 2, 5, "1.abc");
      await page.keyboard.press("Space");

      // 5. code("1") + plain(".")
      await selectOwnTextRange(editor.locator('[data-block-id="negCode10001"]'), 1, 1, ".");
      await page.keyboard.press("Space");

      // 6. plain("1") + code(".")
      await editor.locator('[data-block-id="negCodeDot01"] code').evaluate((codeEl) => {
        const span = codeEl.querySelector('[data-lexical-text="true"]') ?? codeEl;
        const textNode = span.firstChild;
        if (!textNode) throw new Error("Missing inline code dot");
        const editable = codeEl.closest("[contenteditable='true']");
        if (editable instanceof HTMLElement) editable.focus();
        const range = document.createRange();
        range.setStart(textNode, 1);
        range.collapse(true);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
      await page.keyboard.press("Space");

      // 7. Nested code block inside outer block whose own text is "1."
      await editor.locator('[data-block-id="negOuter0001"] > [data-mega-leaf-block="code"]').evaluate((codeEl) => {
        const span = codeEl.querySelector('[data-lexical-text="true"]') ?? codeEl;
        const textNode = span.firstChild;
        if (!textNode) throw new Error("Missing nested code text");
        const editable = codeEl.closest("[contenteditable='true']");
        if (editable instanceof HTMLElement) editable.focus();
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, 1);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
      await page.keyboard.type("1.");
      await page.keyboard.press("Space");

      let latestRoot: SerializedTreeNode[] = [];
      await expect
        .poll(
          () => {
            const last = saved.at(-1)?.root?.children;
            if (!last) return false;
            const nestedCode = findSerializedBlock(last, "negInnerCd01");
            if (nestedCode?.children?.[0]?.text === "1. ") {
              latestRoot = last;
              return true;
            }
            return false;
          },
          { timeout: 15_000 },
        )
        .toBe(true);

      const checkCase = (blockId: string) => findSerializedBlock(latestRoot, blockId);
      // 1
      expect(checkCase("negAftRef001")?.listKind).toBeUndefined();
      expect(checkCase("negAftRef001")?.children).toMatchObject([
        { type: "mega-ref", ref: { kind: "doc", targetId: "doc-r1", targetTitle: "R1" } },
        { type: "text", text: "1. " },
      ]);
      // 2
      expect(checkCase("negSplit0001")?.listKind).toBeUndefined();
      expect(checkCase("negSplit0001")?.children).toMatchObject([
        { type: "text", text: "1" },
        { type: "mega-ref", ref: { kind: "doc", targetId: "doc-r2", targetTitle: "R2" } },
        { type: "text", text: ". " },
      ]);
      // 3
      expect(checkCase("negEnd000001")?.listKind).toBeUndefined();
      expect(checkCase("negEnd000001")?.children).toMatchObject([{ type: "text", text: "1.abc " }]);
      // 4
      expect(checkCase("negRange0001")?.listKind).toBeUndefined();
      expect(checkCase("negRange0001")?.children).toMatchObject([{ type: "text", text: "1. " }]);
      // 5
      expect(checkCase("negCode10001")?.listKind).toBeUndefined();
      expect(checkCase("negCode10001")?.children).toMatchObject([
        { type: "text", text: "1", format: 16 },
        { type: "text", text: ". ", format: 0 },
      ]);
      // 6
      expect(checkCase("negCodeDot01")?.listKind).toBeUndefined();
      expect(checkCase("negCodeDot01")?.children).toMatchObject([
        { type: "text", text: "1", format: 0 },
        { type: "text", text: ". ", format: 16 },
      ]);
      // 7
      expect(checkCase("negOuter0001")?.listKind).toBeUndefined();
      expect(checkCase("negOuter0001")?.children).toMatchObject([
        { type: "text", text: "1." },
        { type: "mega-code-block", blockId: "negInnerCd01", children: [{ type: "text", text: "1. " }] },
      ]);
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-41-07 Backspace outside collapsed block start preserves ordered listKind across middle, after-ref, and range fixtures", async ({ page }) => {
    // 1. Middle of "abc" (after "b"): stays ordered, neighbor intact, text becomes "ac"
    {
      const body = docBody([
        megaBlock("bkMid0000001", [text("abc")], { listKind: "ordered" }),
        megaBlock("bkMidNb00001", [text("邻居1")], { listKind: "ordered" }),
      ]);
      const docId = await createSeededDoc(page, "RN41-07 middle", body);
      try {
        const saved = attachSaveCollector(page, docId);
        await page.goto(`/en/workspace/docs/${docId}`);
        const editor = page.locator('[data-mega-docs="editor"]');
        await expect(editor).toBeVisible({ timeout: 20_000 });
        const target = editor.locator('[data-mega-block][data-block-id="bkMid0000001"]');
        await selectOwnTextRange(target, 2, 2, "abc");
        await page.keyboard.press("Backspace");

        await expectEditorOrderedIndex(editor, "bkMid0000001", 1);
        await expectEditorOrderedIndex(editor, "bkMidNb00001", 2);
        await expect(target).toHaveText("ac");
        await expect
          .poll(
            () => {
              const last = saved.at(-1)?.root?.children;
              if (!last) return false;
              const cur = findSerializedBlock(last, "bkMid0000001");
              const nb = findSerializedBlock(last, "bkMidNb00001");
              return (
                cur?.listKind === "ordered" &&
                cur.children?.[0]?.text === "ac" &&
                nb?.listKind === "ordered" &&
                nb.children?.[0]?.text === "邻居1"
              );
            },
            { timeout: 15_000 },
          )
          .toBe(true);
      } finally {
        await deleteDoc(page, docId);
      }
    }

    // 2. Offset 0 of suffix text after inline ref: stays ordered, neighbor intact, matches deterministic pre-RN-41 baseline 4bac841585287cc041f10b3ca69619f68a32dc19
    {
      const body = docBody([
        megaBlock("ordRefBk0001", [pageRef("doc-ref", "RefPage"), text("后缀")], { listKind: "ordered" }),
        megaBlock("ordRefNb0001", [text("邻居")], { listKind: "ordered" }),
      ]);
      const expectedAfterRefBackspace = {
        root: {
          children: [
            megaBlock("ordRefBk0001", [text("后缀")], { listKind: "ordered" }),
            megaBlock("ordRefNb0001", [text("邻居")], { listKind: "ordered" }),
          ],
          direction: null,
          format: "",
          indent: 0,
          type: "root",
          version: 1,
        },
      };
      const docId = await createSeededDoc(page, "RN41-07 after ref", body);
      try {
        const saved = attachSaveCollector(page, docId);
        await page.goto(`/en/workspace/docs/${docId}`);
        const editor = page.locator('[data-mega-docs="editor"]');
        await expect(editor).toBeVisible({ timeout: 20_000 });
        const target = editor.locator('[data-mega-block][data-block-id="ordRefBk0001"]');
        await selectOwnTextRange(target, 0, 0, "后缀");
        await page.keyboard.press("Backspace");

        await expectEditorOrderedIndex(editor, "ordRefBk0001", 1);
        await expectEditorOrderedIndex(editor, "ordRefNb0001", 2);
        await expect(target).toHaveText("后缀");
        let matched: unknown = null;
        await expect
          .poll(
            () => {
              const last = saved.at(-1);
              const cur = findSerializedBlock(last?.root?.children ?? [], "ordRefBk0001");
              if (cur && cur.children?.length === 1 && cur.children[0]?.text === "后缀") {
                matched = last;
                return true;
              }
              return false;
            },
            { timeout: 15_000 },
          )
          .toBe(true);
        expect(matched).toEqual(expectedAfterRefBackspace);
      } finally {
        await deleteDoc(page, docId);
      }
    }

    // 3. Non-collapsed range selecting "ab" in "abc": stays ordered, neighbor intact, text becomes "c"
    {
      const body = docBody([
        megaBlock("bkRng0000001", [text("abc")], { listKind: "ordered" }),
        megaBlock("bkRngNb00001", [text("邻居3")], { listKind: "ordered" }),
      ]);
      const docId = await createSeededDoc(page, "RN41-07 range", body);
      try {
        const saved = attachSaveCollector(page, docId);
        await page.goto(`/en/workspace/docs/${docId}`);
        const editor = page.locator('[data-mega-docs="editor"]');
        await expect(editor).toBeVisible({ timeout: 20_000 });
        const target = editor.locator('[data-mega-block][data-block-id="bkRng0000001"]');
        await selectOwnTextRange(target, 0, 0, "abc");
        await page.keyboard.press("Shift+ArrowRight");
        await page.keyboard.press("Shift+ArrowRight");
        await expect.poll(() => page.evaluate(() => document.getSelection()?.toString() ?? "")).toBe("ab");
        await page.keyboard.press("Backspace");

        await expectEditorOrderedIndex(editor, "bkRng0000001", 1);
        await expectEditorOrderedIndex(editor, "bkRngNb00001", 2);
        await expect(target).toHaveText("c");
        await expect
          .poll(
            () => {
              const last = saved.at(-1)?.root?.children;
              if (!last) return false;
              const cur = findSerializedBlock(last, "bkRng0000001");
              const nb = findSerializedBlock(last, "bkRngNb00001");
              return (
                cur?.listKind === "ordered" &&
                cur.children?.[0]?.text === "c" &&
                nb?.listKind === "ordered" &&
                nb.children?.[0]?.text === "邻居3"
              );
            },
            { timeout: 15_000 },
          )
          .toBe(true);
      } finally {
        await deleteDoc(page, docId);
      }
    }
  });

  test("RN-41-08 typing x immediately after 1. + Space conversion prepends x before original text", async ({ page }) => {
    const docId = await createSeededDoc(page, "RN41-08 caret position", rn41BlockABody());
    try {
      const saved = attachSaveCollector(page, docId);
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });

      const blockA = editor.locator('[data-mega-block][data-block-id="rn41blkA0001"]');
      await selectOwnTextRange(blockA, 0, 0, "abc");
      await page.keyboard.type("1.");
      await page.keyboard.press("Space");
      await page.keyboard.type("x");

      await expect(blockA).toContainText("xabc");
      await expect
        .poll(
          () => {
            const cur = findSerializedBlock(saved.at(-1)?.root?.children ?? [], "rn41blkA0001");
            return cur?.listKind === "ordered" && cur.children?.[0]?.text === "xabc";
          },
          { timeout: 15_000 },
        )
        .toBe(true);
    } finally {
      await deleteDoc(page, docId);
    }
  });

  test("RN-41-09 Backspace at start of ordered block A clears listKind while keeping content and renumbers B to 1", async ({ page }) => {
    const docId = await createSeededDoc(page, "RN41-09 start backspace", rn41BlockABody());
    try {
      const saved = attachSaveCollector(page, docId);
      await page.goto(`/en/workspace/docs/${docId}`);
      const editor = page.locator('[data-mega-docs="editor"]');
      await expect(editor).toBeVisible({ timeout: 20_000 });

      // Replay RN-41-08 setup
      const blockA = editor.locator('[data-mega-block][data-block-id="rn41blkA0001"]');
      await selectOwnTextRange(blockA, 0, 0, "abc");
      await page.keyboard.type("1.");
      await page.keyboard.press("Space");
      await page.keyboard.type("x");
      await expectEditorOrderedIndex(editor, "rn41blkA0001", 1);
      await expectEditorOrderedIndex(editor, "rn41blkB0001", 2);

      // Move caret to true start of A and press Backspace
      await selectOwnTextRange(blockA, 0, 0, "xabc");
      await page.keyboard.press("Backspace");

      await expect(blockA).not.toHaveAttribute("data-list-kind");
      await expect(blockA).not.toHaveAttribute("data-list-index");
      await expect(editor.locator('[data-mega-content="list-index"][data-block-id="rn41blkA0001"]')).toHaveCount(0);
      await expectEditorOrderedIndex(editor, "rn41blkB0001", 1);

      let clearedA: SerializedTreeNode | null = null;
      await expect
        .poll(
          () => {
            for (let i = saved.length - 1; i >= 0; i -= 1) {
              const candidate = findSerializedBlock(saved[i]?.root?.children ?? [], "rn41blkA0001");
              if (candidate && candidate.listKind === undefined && candidate.children?.[0]?.text === "xabc") {
                clearedA = candidate;
                return true;
              }
            }
            return false;
          },
          { timeout: 15_000 },
        )
        .toBe(true);

      expect(clearedA).toMatchObject({
        blockId: "rn41blkA0001",
        children: [
          { type: "text", text: "xabc", format: 0 },
          { type: "text", text: "粗体", format: 1 },
          { type: "mega-ref", ref: { kind: "doc", targetId: "doc-guide", targetTitle: "指南" } },
        ],
      });
    } finally {
      await deleteDoc(page, docId);
    }
  });
});
