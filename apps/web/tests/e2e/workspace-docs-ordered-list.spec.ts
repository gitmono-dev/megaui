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
        data: { body: v2Body, summary: "Reordered current version" },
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
