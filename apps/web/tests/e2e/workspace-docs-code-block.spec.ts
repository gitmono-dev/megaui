import { expect, type Locator, type Page, test } from "@playwright/test";

import { mintSessionCookies } from "./helpers/session";
import { stubWorkspace } from "./helpers/workspace-docs-roam-fixture";

const text = (value: string, format = 0) => ({
  detail: 0, format, mode: "normal", style: "", text: value, type: "text", version: 1,
});
const code = (blockId: string, value: string) => ({
  blockId, children: [text(value)], direction: null, format: "", indent: 0, language: "", type: "mega-code-block", version: 1,
});
const rule = (blockId: string) => ({
  blockId, children: [], direction: null, format: "", indent: 0, type: "mega-hr-block", version: 1,
});
const block = (blockId: string, children: readonly object[], collapsed = false) => ({
  blockId, children, collapsed, direction: null, format: "", indent: 0, type: "mega-block", variant: "text", version: 1,
});
const documentBody = (children: readonly object[]) => JSON.stringify({
  root: { children, direction: null, format: "", indent: 0, type: "root", version: 1 },
});

function leafParentBody(): string {
  return documentBody([
    block("parentcode01", [text("keep "), text("inl", 16), code("childcode001", "nested code")]),
    block("parentrule01", [text("keep "), text("inl", 16), rule("childrule001")]),
    block("plaincode001", [text("keep "), text("onlyinl", 16)]),
  ]);
}

function focusBody(): string {
  return documentBody([
    block("blockA000001", [
      text("Alpha"),
      block("blockB000001", [
        text("Bravo"),
        code("codeBblock01", "bravo code"),
        rule("hrBblock0001"),
        block("blockD000001", [
          text("Delta"),
          code("codeDblock01", "delta code"),
          rule("hrDblock0001"),
        ], true),
      ]),
      code("codeAblock01", "alpha code"),
      rule("hrAblock0001"),
    ]),
    code("codeRoot0001", "root code"),
    rule("hrRoot000001"),
  ]);
}

function outlineBlock(scope: Page | Locator, blockId: string): Locator {
  return scope.locator(`[data-mega-block][data-block-id="${blockId}"]`);
}

function leafCode(scope: Page | Locator, value: string): Locator {
  return scope.locator('code[data-mega-leaf-block="code"]').filter({ hasText: value });
}

function divider(scope: Page | Locator, blockId: string): Locator {
  return scope.locator(`hr[data-block-id="${blockId}"]`);
}

async function hoverBullet(page: Page, target: Locator): Promise<void> {
  const bullet = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element, "::before");
    return {
      x: rect.left + Number.parseFloat(style.left) + Number.parseFloat(style.width) / 2,
      y: rect.top + Number.parseFloat(style.top) + Number.parseFloat(style.height) / 2,
    };
  });
  await page.mouse.move(bullet.x, bullet.y);
}

async function openEditor(page: Page, docId: string, body: string, query = ""): Promise<void> {
  await stubWorkspace(page, docId, body);
  await page.goto(`/en/workspace/docs/${docId}${query}`);
  const ready = query.includes("v=")
    ? page.locator('[data-mega-content="reader"]')
    : page.locator('[data-mega-docs="editor"]');
  await expect(ready).toBeVisible({ timeout: 20_000 });
}

test.describe("workspace docs code and divider leaves", () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies(mintSessionCookies().cookies);
  });

  test("RN-04-12 /code keeps one bullet, highlights pasted Go, and saves only the source and language", async ({ page }) => {
    const docId = "doc_code_language";
    await openEditor(page, docId, documentBody([block("trigger00001", [])]));
    await outlineBlock(page, "trigger00001").click();
    await page.keyboard.type("/code");
    const menu = page.locator('[data-mega-content="quick-command-menu"]');
    await expect(menu.getByRole("option").first()).toHaveAccessibleName("Code inline");
    await expect(menu.getByRole("option", { name: "Rust Code block", exact: true })).toHaveCount(1);
    await menu.getByRole("option", { name: "Code block", exact: true }).click();
    const leaf = page.locator('code[data-mega-leaf-block="code"]');
    await expect(outlineBlock(page, "trigger00001")).toHaveCount(0);
    const source = "func main() {\n    // [[literal]]\n    println(\"hello\")\n}\n";
    await leaf.evaluate((element, value) => {
      const data = new DataTransfer();
      data.setData("text/plain", value);
      element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    }, source);
    await expect(leaf).toHaveAttribute("data-code-lines", "1\n2\n3\n4\n5");
    await expect(leaf).toHaveCSS("display", "block");
    expect(await leaf.evaluate((element) => getComputedStyle(element, "::before").width)).toBe("5px");
    await expect.poll(() => page.evaluate(() => CSS.highlights.get("mega-code-keyword")?.size ?? 0)).toBeGreaterThan(0);
    expect(await leaf.evaluate((element) => {
      const span = element.querySelector("span")!;
      return getComputedStyle(span, "::highlight(mega-code-keyword)").color !== getComputedStyle(span).color;
    })).toBe(true);
    await page.getByRole("button", { name: "Fold code", exact: true }).click();
    await expect(leaf).toHaveAttribute("data-code-lines", "1\n5");
    await page.getByRole("button", { name: "Expand code", exact: true }).click();
    const saved = page.waitForRequest((request) => request.url().includes("/" + docId + "/save") &&
      request.method() === "POST" && request.postDataJSON().body.includes('"language":"go"'));
    await page.getByRole("combobox", { name: "Code language" }).selectOption("go");
    await expect(leaf).toHaveAttribute("data-language", "go");
    const nodes = JSON.parse((await saved).postDataJSON().body).root.children;
    expect(nodes).toMatchObject([{ type: "mega-code-block", blockId: "trigger00001", language: "go" }]);
    expect(nodes[0].children.map((item: { type: string; text?: string }) =>
      item.type === "linebreak" ? "\n" : item.text).join("")).toBe(source);
  });

  test("RN-04-13 inline code, typed Rust fences and language commands are separate", async ({ page }) => {
    await openEditor(page, "doc_code_fences", documentBody([block("trigger00001", [])]));
    await outlineBlock(page, "trigger00001").click();
    await page.keyboard.type("/code");
    await page.keyboard.press("Enter");
    await page.keyboard.type("inline");
    await expect(outlineBlock(page, "trigger00001").locator("code")).toHaveText("inline");
    await page.keyboard.press("Enter");
    await page.keyboard.type("```rust");
    await page.keyboard.press("Enter");
    const leaf = page.locator('code[data-mega-leaf-block="code"]');
    await expect(leaf).toHaveAttribute("data-language", "rust");
    await page.keyboard.type("fn main() {}");
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.keyboard.type("/go");
    await page.getByRole("option", { name: "Go Code block", exact: true }).click();
    await expect(leaf).toHaveCount(2);
    await expect(leaf.last()).toHaveAttribute("data-language", "go");
  });

  test("RN-40-01 a parent of only a code block or divider shows a fold button", async ({ page }) => {
    await openEditor(page, "doc_rn40_fold_button", leafParentBody());
    const codeParent = outlineBlock(page, "parentcode01");
    const ruleParent = outlineBlock(page, "parentrule01");
    const plainParent = outlineBlock(page, "plaincode001");
    const codeLeaf = leafCode(page, "nested code");
    await hoverBullet(page, codeParent);
    await expect(page.locator('[data-mega-content="collapse-toggle"][data-block-id="parentcode01"]')).toHaveCSS("opacity", "1");
    await hoverBullet(page, ruleParent);
    await expect(page.locator('[data-mega-content="collapse-toggle"][data-block-id="parentrule01"]')).toHaveCSS("opacity", "1");
    expect(await codeLeaf.evaluate((element) => element.hasAttribute("data-block-id"))).toBe(false);
    await hoverBullet(page, plainParent);
    await expect(page.locator('[data-mega-content="collapse-toggle"][data-block-id="plaincode001"]')).toHaveCount(0);
  });

  test("RN-40-02 folding hides the leaf and keeps the parent's inline code", async ({ page }) => {
    await openEditor(page, "doc_rn40_fold_hide", leafParentBody());
    for (const [parentId, leaf] of [
      ["parentcode01", leafCode(page, "nested code")],
      ["parentrule01", divider(page, "childrule001")],
    ] as const) {
      const parent = outlineBlock(page, parentId);
      await hoverBullet(page, parent);
      await page.locator(`[data-mega-content="collapse-toggle"][data-block-id="${parentId}"]`).click();
      await expect(leaf).toBeHidden();
      await expect(parent.locator('code:not([data-mega-leaf-block="code"])')).toBeVisible();
    }
  });

  test("RN-40-03 expanding shows the code block and divider again", async ({ page }) => {
    await openEditor(page, "doc_rn40_fold_show", leafParentBody());
    for (const [parentId, leaf] of [
      ["parentcode01", leafCode(page, "nested code")],
      ["parentrule01", divider(page, "childrule001")],
    ] as const) {
      const parent = outlineBlock(page, parentId);
      const toggle = page.locator(`[data-mega-content="collapse-toggle"][data-block-id="${parentId}"]`);
      await hoverBullet(page, parent);
      await toggle.click();
      await hoverBullet(page, parent);
      await toggle.click();
      await expect(leaf).toBeVisible();
    }
  });

  test("RN-40-11 expanded code keeps the text it had before folding", async ({ page }) => {
    await openEditor(page, "doc_rn40_fold_text", leafParentBody());
    const parent = outlineBlock(page, "parentcode01");
    const leaf = leafCode(page, "nested code");
    await expect(leaf).toHaveText("nested code");
    await hoverBullet(page, parent);
    const toggle = page.locator('[data-mega-content="collapse-toggle"][data-block-id="parentcode01"]');
    await toggle.click();
    await hoverBullet(page, parent);
    await toggle.click();
    await expect(leaf).toHaveText("nested code");
  });

  test("RN-40-04 focusing B hides leaves outside B and under the folded descendant", async ({ page }) => {
    await openEditor(page, "doc_rn40_focus_hide", focusBody(), "?block=blockB000001");
    await expect(page.locator('[data-mega-content="outliner"][data-mega-block-focus="blockB000001"]')).toBeVisible();
    await expect(leafCode(page, "alpha code")).toBeHidden();
    await expect(divider(page, "hrAblock0001")).toBeHidden();
    await expect(leafCode(page, "root code")).toBeHidden();
    await expect(divider(page, "hrRoot000001")).toBeHidden();
    await expect(leafCode(page, "delta code")).toBeHidden();
    await expect(divider(page, "hrDblock0001")).toBeHidden();
  });

  test("RN-40-05 leaves inside B stay visible and follow the descendant fold", async ({ page }) => {
    await openEditor(page, "doc_rn40_focus_inside", focusBody(), "?block=blockB000001");
    await expect(page.locator('[data-mega-block-focus="blockB000001"]')).toBeVisible();
    await expect(leafCode(page, "bravo code")).toBeVisible();
    await expect(divider(page, "hrBblock0001")).toBeVisible();
    const folded = outlineBlock(page, "blockD000001");
    const toggle = page.locator('[data-mega-content="collapse-toggle"][data-block-id="blockD000001"]');
    await hoverBullet(page, folded);
    await toggle.click();
    await expect(leafCode(page, "delta code")).toBeVisible();
    await expect(divider(page, "hrDblock0001")).toBeVisible();
    await hoverBullet(page, folded);
    await toggle.click();
    await expect(leafCode(page, "delta code")).toBeHidden();
    await expect(divider(page, "hrDblock0001")).toBeHidden();
  });

  test("RN-40-06 leaving focus shows the leaves outside B", async ({ page }) => {
    await openEditor(page, "doc_rn40_focus_exit", focusBody(), "?block=blockB000001");
    await expect(page.locator('[data-mega-block-focus="blockB000001"]')).toBeVisible();
    await page.locator('[data-mega-docs="editor"] [contenteditable="true"]').first().click();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-mega-content="outliner"][data-mega-block-focus]')).toHaveCount(0);
    await expect(leafCode(page, "alpha code")).toBeVisible();
    await expect(divider(page, "hrAblock0001")).toBeVisible();
    await expect(leafCode(page, "root code")).toBeVisible();
    await expect(divider(page, "hrRoot000001")).toBeVisible();
  });

  test("RN-40-07 the sidebar focuses B while the main outline keeps its leaves", async ({ page }) => {
    await openEditor(page, "doc_rn40_sidebar", focusBody());
    await outlineBlock(page, "blockB000001").getByText("Bravo", { exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in sidebar" }).click();
    const panel = page.getByRole("complementary", { name: "Block sidebar" });
    const main = page.locator('[data-mega-docs="editor"]').first();
    const sidebarEditor = panel.locator('[contenteditable="true"]');
    await expect(sidebarEditor).toBeVisible();
    await expect(sidebarEditor).toContainText("Bravo");
    await expect(leafCode(panel, "bravo code")).toBeVisible();
    await expect(divider(panel, "hrBblock0001")).toBeVisible();
    await expect(leafCode(panel, "alpha code")).toBeHidden();
    await expect(divider(panel, "hrAblock0001")).toBeHidden();
    await expect(leafCode(panel, "root code")).toBeHidden();
    await expect(divider(panel, "hrRoot000001")).toBeHidden();
    const folded = outlineBlock(panel, "blockD000001");
    const toggle = panel.locator('[data-mega-content="collapse-toggle"][data-block-id="blockD000001"]');
    await hoverBullet(page, folded);
    await toggle.click();
    await expect(leafCode(panel, "delta code")).toBeVisible();
    await expect(divider(panel, "hrDblock0001")).toBeVisible();
    await hoverBullet(page, folded);
    await toggle.click();
    await expect(leafCode(panel, "delta code")).toBeHidden();
    await expect(divider(panel, "hrDblock0001")).toBeHidden();
    await expect(leafCode(main, "root code")).toBeVisible();
    await expect(divider(main, "hrRoot000001")).toBeVisible();
    await expect(leafCode(main, "alpha code")).toBeVisible();
    await expect(divider(main, "hrAblock0001")).toBeVisible();
    await expect(leafCode(main, "bravo code")).toBeVisible();
    await expect(divider(main, "hrBblock0001")).toBeVisible();
  });

  test("RN-40-08 the reader folds a code block or divider and keeps inline code", async ({ page }) => {
    await openEditor(page, "doc_rn40_reader_fold", leafParentBody(), "?v=1");
    const reader = page.locator('[data-mega-content="reader"]');
    await expect(reader).toBeVisible();
    for (const [parentId, leaf] of [
      ["parentcode01", leafCode(reader, "nested code")],
      ["parentrule01", divider(reader, "childrule001")],
    ] as const) {
      const parent = outlineBlock(reader, parentId);
      await page.locator(`[data-overlay-key="collapse:${parentId}"]`).click();
      await expect(leaf).toBeHidden();
      await expect(parent.locator('code:not([data-mega-leaf-block="code"])')).toBeVisible();
    }
    await expect(page.locator('[data-overlay-key="collapse:plaincode001"]')).toHaveCount(0);
  });

  test("RN-40-09 the reader shows the leaf again after a second click", async ({ page }) => {
    await openEditor(page, "doc_rn40_reader_show", leafParentBody(), "?v=1");
    const reader = page.locator('[data-mega-content="reader"]');
    for (const [parentId, leaf] of [
      ["parentcode01", leafCode(reader, "nested code")],
      ["parentrule01", divider(reader, "childrule001")],
    ] as const) {
      const toggle = page.locator(`[data-overlay-key="collapse:${parentId}"]`);
      await toggle.click();
      await toggle.click();
      await expect(leaf).toBeVisible();
    }
  });

  test("RN-35-08 one keypress changes the code block once", async ({ page }) => {
    const suffix = Math.random().toString(36).slice(2);
    await openEditor(page, `doc_rn35_enter_${suffix}`, documentBody([
      code("codeblock001", "abcd"),
    ]));
    const editor = page.locator('[data-mega-docs="editor"]');
    const blockCount = await editor.locator("[data-mega-block]").count();
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, 2);
    await page.keyboard.press("Enter");
    await page.keyboard.type("X");
    await expect.poll(() => page.locator('code[data-mega-leaf-block="code"]').innerText()).toBe("ab\nXcd");
    await expect(editor.locator("[data-mega-block]")).toHaveCount(blockCount);

    await openEditor(page, `doc_rn35_mod_${suffix}`, documentBody([
      code("codeblock001", "abcd"),
    ]));
    const modEditor = page.locator('[data-mega-docs="editor"]');
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, 2);
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.keyboard.type("Z");
    await expect(page.locator('code[data-mega-leaf-block="code"]')).toHaveText("abcd");
    await expect(modEditor.locator("[data-mega-block]")).toHaveCount(1);
    await expect(modEditor.locator("[data-mega-block]").last()).toHaveText("Z");

    await openEditor(page, `doc_rn35_empty_${suffix}`, documentBody([
      block("lineabc00001", [text("abc")]),
      emptyCode("emptycode001"),
    ]));
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, -1);
    await page.keyboard.press("Backspace");
    await page.keyboard.type("X");
    await expect(page.locator('code[data-mega-leaf-block="code"]')).toHaveCount(0);
    await expect(outlineBlock(page, "lineabc00001")).toHaveText("abcX");
  });

  test("RN-35-09 tab and shift-tab stay inside the code block", async ({ page }) => {
    const suffix = Math.random().toString(36).slice(2);
    const cases = [
      { body: code("codeblock001", "abcd"), offset: 2, key: "Tab", expected: "ab  Xcd" },
      { body: code("codeblock001", "  abcd"), offset: 4, key: "Shift+Tab", expected: "abXcd" },
      { body: code("codeblock001", "abcd"), offset: 2, key: "Shift+Tab", expected: "abXcd" },
    ] as const;
    for (const [index, item] of cases.entries()) {
      await openEditor(page, `doc_rn35_tab_${suffix}_${index}`, documentBody([item.body]));
      await expect(page.getByRole("button", { name: "Rename" })).toBeVisible();
      await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, item.offset);
      await page.keyboard.press(item.key);
      const editable = page.locator('[data-mega-docs="editor"] [contenteditable="true"]');
      await expect.poll(() => editable.evaluate((root) => {
        const active = document.activeElement;
        return Boolean(active && (active === root || root.contains(active)));
      })).toBe(true);
      await page.keyboard.type("X");
      await expect.poll(() => page.locator('code[data-mega-leaf-block="code"]').innerText()).toBe(item.expected);
    }
  });

  test("RN-35-10 unhandled deletes keep the browser result", async ({ page }) => {
    const suffix = Math.random().toString(36).slice(2);
    await openEditor(page, `doc_rn35_delete_${suffix}`, documentBody([code("codeblock001", "abc")]));
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, 0);
    await page.keyboard.press("Delete");
    await expect(page.locator('code[data-mega-leaf-block="code"]')).toHaveText("bc");

    await openEditor(page, `doc_rn35_mid_${suffix}`, documentBody([code("codeblock001", "abc")]));
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, 2);
    await page.keyboard.press("Backspace");
    await expect(page.locator('code[data-mega-leaf-block="code"]')).toHaveText("ac");

    await openEditor(page, `doc_rn35_sel_${suffix}`, documentBody([code("codeblock001", "abc")]));
    await selectRange(page, page.locator('code[data-mega-leaf-block="code"]'), 0, 2);
    await page.keyboard.press("Backspace");
    await expect(page.locator('code[data-mega-leaf-block="code"]')).toHaveText("c");

    await openEditor(page, `doc_rn35_line_${suffix}`, documentBody([
      { blockId: "codeblock001", children: [text("ab"), { type: "linebreak", version: 1 }, text("cd")], direction: null, format: "", indent: 0, language: "", type: "mega-code-block", version: 1 },
    ]));
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 1, 0);
    await page.keyboard.press("Backspace");
    await expect.poll(() => page.locator('code[data-mega-leaf-block="code"]').innerText()).toBe("abcd");

    await openEditor(page, `doc_rn35_keep_${suffix}`, documentBody([
      block("lineabc00001", [text("abc")]),
      emptyCode("emptycode001"),
    ]));
    await placeCaret(page.locator('code[data-mega-leaf-block="code"]'), 0, -1);
    await page.keyboard.press("Delete");
    await expect(page.locator('code[data-mega-leaf-block="code"]')).toHaveCount(1);
    await expect(outlineBlock(page, "lineabc00001")).toHaveText("abc");
  });

  test("RN-26-03 keeps saved [[title]] literal in a code block during document save", async ({ page }) => {
    const suffix = Math.random().toString(36).slice(2);
    const docId = `doc_rn26_save_${suffix}`;
    const marker = `RN2603_${suffix}`;
    const initialCodeText = text("[[标题]]", 0);
    const savedBodies: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes(`/api/mega/docs/${docId}/save`)) {
        try {
          const parsed = JSON.parse(request.postData() ?? "{}") as { body?: string };
          if (typeof parsed.body === "string") savedBodies.push(parsed.body);
        } catch {
          // ignore non-JSON payloads
        }
      }
    });

    await openEditor(page, docId, documentBody([
      code("codeblock001", "[[标题]]"),
      block("markerblk001", [text("note")]),
    ]));
    await expect(leafCode(page, "[[标题]]")).toHaveText("[[标题]]");
    await placeCaret(outlineBlock(page, "markerblk001"), 0, 4);
    await page.keyboard.type(` ${marker}`);

    await expect.poll(() => savedBodies.find((body) => body.includes(marker)) ?? "", { timeout: 15_000 }).toContain(marker);
    const matchingBody = savedBodies.find((body) => body.includes(marker))!;
    const parsed = JSON.parse(matchingBody) as {
      root: { children: Array<{ blockId?: string; type?: string; children?: Array<{ type?: string; text?: string; format?: number }> }> };
    };
    const savedCode = parsed.root.children.find((child) => child.blockId === "codeblock001");
    expect(savedCode?.type).toBe("mega-code-block");
    expect(savedCode?.children).toHaveLength(1);
    expect({
      type: savedCode?.children?.[0]?.type,
      text: savedCode?.children?.[0]?.text,
      format: savedCode?.children?.[0]?.format,
    }).toEqual({
      type: initialCodeText.type,
      text: initialCodeText.text,
      format: initialCodeText.format,
    });
    await expect(leafCode(page, "[[标题]]")).toHaveText("[[标题]]");
  });

  test("RN-26-13 typing Space inside or across code contexts inserts a literal space without prefix conversion", async ({ page }) => {
    const suffix = Math.random().toString(36).slice(2);

    type SavedNode = { type?: string; variant?: string; text?: string; format?: number; children?: SavedNode[] };
    const watchSaves = (docId: string) => {
      const saves: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().includes(`/api/mega/docs/${docId}/save`)) {
          try {
            const parsed = JSON.parse(request.postData() ?? "{}") as { body?: string };
            if (typeof parsed.body === "string") saves.push(parsed.body);
          } catch {
            // ignore non-JSON payloads
          }
        }
      });
      return saves;
    };
    const inlineChars = (blockNode: SavedNode | undefined): Array<{ char: string; format: number }> => {
      const out: Array<{ char: string; format: number }> = [];
      for (const child of blockNode?.children ?? []) {
        if (child.type !== "text") continue;
        for (const ch of child.text ?? "") out.push({ char: ch, format: child.format ?? 0 });
      }
      return out;
    };
    const findSavedBlock = (saves: readonly string[], predicate: (blockNode: SavedNode) => boolean): SavedNode | null => {
      for (let i = saves.length - 1; i >= 0; i -= 1) {
        const parsed = JSON.parse(saves[i]!) as { root: { children: SavedNode[] } };
        const first = parsed.root.children[0];
        if (first && predicate(first)) return first;
      }
      return null;
    };
    const waitReady = async (docId: string, body: string) => {
      await openEditor(page, docId, body);
      await expect(page.locator('[data-mega-docs="collab-mode"]')).toHaveAttribute("data-mode", "collab", { timeout: 15_000 });
    };

    {
      const docId = `doc_rn26_space1_${suffix}`;
      const saves = watchSaves(docId);
      await waitReady(docId, documentBody([
        block("outerblk0001", [text("#"), code("nestedcode01", "ab")]),
      ]));
      await placeCaret(leafCode(page, "ab"), 0, 1);
      await page.keyboard.press("Space");
      await expect(outlineBlock(page, "outerblk0001")).toHaveAttribute("data-mega-block", "text");
      await expect(leafCode(page, "a b")).toHaveText("a b");
      await expect.poll(() => Boolean(findSavedBlock(saves, (node) =>
        node.children?.some((child) => child.type === "mega-code-block" && child.children?.some((t) => t.text === "a b")) ?? false,
      )), { timeout: 15_000 }).toBe(true);
      const saved = findSavedBlock(saves, (node) =>
        node.children?.some((child) => child.type === "mega-code-block" && child.children?.some((t) => t.text === "a b")) ?? false,
      )!;
      expect(saved.variant).toBe("text");
      expect(inlineChars(saved)).toEqual([{ char: "#", format: 0 }]);
      expect(saved.children?.[1]).toMatchObject({
        type: "mega-code-block",
        children: [expect.objectContaining({ text: "a b", format: 0 })],
      });
    }

    {
      const docId = `doc_rn26_space2_${suffix}`;
      const saves = watchSaves(docId);
      await waitReady(docId, documentBody([
        block("codehash0001", [text("#", 16)]),
      ]));
      await placeCaret(outlineBlock(page, "codehash0001"), 0, 1);
      await page.keyboard.press("Space");
      await expect(outlineBlock(page, "codehash0001")).toHaveAttribute("data-mega-block", "text");
      await expect.poll(() => Boolean(findSavedBlock(saves, (node) =>
        inlineChars(node).map((item) => item.char).join("") === "# ",
      )), { timeout: 15_000 }).toBe(true);
      const saved = findSavedBlock(saves, (node) =>
        inlineChars(node).map((item) => item.char).join("") === "# ",
      )!;
      expect(saved.variant).toBe("text");
      const chars = inlineChars(saved);
      expect(chars.map((item) => item.char).join("")).toBe("# ");
      expect(chars[0]).toEqual({ char: "#", format: 16 });
    }

    {
      const docId = `doc_rn26_space3_${suffix}`;
      const saves = watchSaves(docId);
      await waitReady(docId, documentBody([
        block("prefixcode01", [text("# ", 0), text("ab", 16)]),
      ]));
      await placeCaret(outlineBlock(page, "prefixcode01"), 1, 1);
      await page.keyboard.press("Space");
      await expect(outlineBlock(page, "prefixcode01")).toHaveAttribute("data-mega-block", "text");
      await expect.poll(() => Boolean(findSavedBlock(saves, (node) =>
        inlineChars(node).map((item) => item.char).join("") === "# a b",
      )), { timeout: 15_000 }).toBe(true);
      const saved = findSavedBlock(saves, (node) =>
        inlineChars(node).map((item) => item.char).join("") === "# a b",
      )!;
      expect(saved.variant).toBe("text");
      expect(inlineChars(saved)).toEqual([
        { char: "#", format: 0 },
        { char: " ", format: 0 },
        { char: "a", format: 16 },
        { char: " ", format: 16 },
        { char: "b", format: 16 },
      ]);
    }

    {
      const docId = `doc_rn26_space4_${suffix}`;
      const saves = watchSaves(docId);
      await waitReady(docId, documentBody([
        block("midhash00001", [text("#", 0), text("#", 16), text("#", 0)]),
      ]));
      await placeCaret(outlineBlock(page, "midhash00001"), 2, 1);
      await page.keyboard.press("Space");
      await expect(outlineBlock(page, "midhash00001")).toHaveAttribute("data-mega-block", "text");
      await expect.poll(() => Boolean(findSavedBlock(saves, (node) =>
        inlineChars(node).map((item) => item.char).join("") === "### ",
      )), { timeout: 15_000 }).toBe(true);
      const saved = findSavedBlock(saves, (node) =>
        inlineChars(node).map((item) => item.char).join("") === "### ",
      )!;
      expect(saved.variant).toBe("text");
      const chars = inlineChars(saved);
      expect(chars.map((item) => item.char).join("")).toBe("### ");
      expect(chars.slice(0, 3)).toEqual([
        { char: "#", format: 0 },
        { char: "#", format: 16 },
        { char: "#", format: 0 },
      ]);
    }
  });

  test("RN-36-05 suppresses all four typeahead menus and search requests inside code blocks on the document page", async ({ page }) => {
    test.setTimeout(60_000);
    const suffix = Math.random().toString(36).slice(2);
    const docId = `doc_rn36_menus_${suffix}`;

    type SavedNode = {
      blockId?: string;
      type?: string;
      variant?: string;
      text?: string;
      format?: number;
      children?: SavedNode[];
    };

    const searchQueries: string[] = [];
    let inFlightSearch = 0;
    const savedBodies: string[] = [];

    // Mount one shared network listener BEFORE any ordinary-block typing.
    page.on("request", (request) => {
      const url = request.url();
      if (url.includes("/api/mega/search")) {
        inFlightSearch += 1;
        searchQueries.push(new URL(url).searchParams.get("q") ?? "");
      }
      if (request.method() === "POST" && url.includes(`/api/mega/docs/${docId}/save`)) {
        try {
          const parsed = JSON.parse(request.postData() ?? "{}") as { body?: string };
          if (typeof parsed.body === "string") savedBodies.push(parsed.body);
        } catch {
          // ignore non-JSON payloads
        }
      }
    });
    const finishSearch = (request: { url(): string }) => {
      if (request.url().includes("/api/mega/search")) {
        inFlightSearch = Math.max(0, inFlightSearch - 1);
      }
    };
    page.on("requestfinished", finishSearch);
    page.on("requestfailed", finishSearch);

    const findNodeById = (nodes: readonly SavedNode[] | undefined, blockId: string): SavedNode | null => {
      for (const node of nodes ?? []) {
        if (node.blockId === blockId) return node;
        const nested = findNodeById(node.children, blockId);
        if (nested) return nested;
      }
      return null;
    };
    const nodeText = (node: SavedNode | null | undefined): string => {
      if (!node) return "";
      if (node.type === "text") return node.text ?? "";
      if (node.type === "linebreak") return "\n";
      return (node.children ?? []).map(nodeText).join("");
    };
    const latestSavedNode = (blockId: string): SavedNode | null => {
      for (let i = savedBodies.length - 1; i >= 0; i -= 1) {
        const parsed = JSON.parse(savedBodies[i]!) as { root?: { children?: SavedNode[] } };
        const found = findNodeById(parsed.root?.children, blockId);
        if (found) return found;
      }
      return null;
    };

    const allMenus = page.locator(
      '[data-mega-content="wikilink-menu"], [data-mega-content="block-ref-menu"], [data-mega-content="embed-menu"], [data-mega-content="quick-command-menu"]',
    );

    await openEditor(
      page,
      docId,
      documentBody([
        block("plainblk0001", [text("ordinary ")]),
        block("outerwiki001", [text("outer wiki"), code("codewiki0001", "seed ")]),
        block("outerbref001", [text("outer bref"), code("codebref0001", "seed ")]),
        block("outeremb0001", [text("outer emb"), code("codeemb00001", "seed ")]),
        block("outerslsh001", [text("outer slash"), code("codeslsh0001", "seed ")]),
        block("slashouter01", [
          text("outer keep"),
          code("slashcode001", "x"),
          block("slashchild01", [text("child keep")]),
        ]),
      ]),
    );
    await expect(page.locator('[data-mega-docs="collab-mode"]')).toHaveAttribute("data-mode", "collab", { timeout: 15_000 });

    // Phase 1: ordinary block opens all four menus and fires block/embed search requests on the shared listener.
    const ordinaryCases = [
      { input: "[[", menu: "wikilink-menu", expectedSearch: null },
      { input: "((alpha", menu: "block-ref-menu", expectedSearch: "alpha" },
      { input: "{{beta", menu: "embed-menu", expectedSearch: "beta" },
      { input: "/", menu: "quick-command-menu", expectedSearch: null },
    ] as const;

    for (const item of ordinaryCases) {
      await placeCaret(outlineBlock(page, "plainblk0001"), 0, "ordinary ".length);
      await page.keyboard.type(item.input, { delay: 30 });
      await expect(page.locator(`[data-mega-content="${item.menu}"]`)).toBeVisible();
      if (item.expectedSearch !== null) {
        await expect.poll(() => searchQueries.some((q) => q.includes(item.expectedSearch))).toBe(true);
      }
      for (let i = 0; i < item.input.length; i += 1) {
        await page.keyboard.press("Backspace");
      }
      await expect(allMenus).toHaveCount(0);
    }

    // Wait for ordinary-block search requests to settle, then clear listener before first code-block keystroke.
    await expect.poll(() => inFlightSearch).toBe(0);
    await page.waitForTimeout(300);
    await expect.poll(() => inFlightSearch).toBe(0);
    searchQueries.length = 0;

    // Phase 2: inside code blocks, type triggers + distinct queries key-by-key.
    const codeCases = [
      { outerId: "outerwiki001", codeId: "codewiki0001", input: "[[gamma", checkSearch: false },
      { outerId: "outerbref001", codeId: "codebref0001", input: "((delta", checkSearch: true },
      { outerId: "outeremb0001", codeId: "codeemb00001", input: "{{epsilon", checkSearch: true },
      { outerId: "outerslsh001", codeId: "codeslsh0001", input: "/cmd", checkSearch: false },
    ] as const;

    for (const item of codeCases) {
      const targetCode = outlineBlock(page, item.outerId).locator('code[data-mega-leaf-block="code"]');
      await placeCaret(targetCode, 0, "seed ".length);
      await page.keyboard.type(item.input, { delay: 40 });
      await expect(allMenus).toHaveCount(0);
      await expect
        .poll(() => nodeText(latestSavedNode(item.codeId)), { timeout: 15_000 })
        .toBe(`seed ${item.input}`);
      await expect(allMenus).toHaveCount(0);
      if (item.checkSearch) {
        expect(searchQueries).toEqual([]);
      }
    }
    expect(searchQueries).toEqual([]);

    // Phase 3: standalone `/` inside a code block followed by Enter adds one newline and leaves the outer block untouched.
    const slashCode = outlineBlock(page, "slashouter01").locator('code[data-mega-leaf-block="code"]');
    await selectRange(page, slashCode, 0, 1);
    await page.keyboard.type("/");
    await expect(allMenus).toHaveCount(0);
    await expect
      .poll(() => nodeText(latestSavedNode("slashcode001")), { timeout: 15_000 })
      .toBe("/");
    const beforeOuter = structuredClone(latestSavedNode("slashouter01")!);
    const beforeSlashCode = findNodeById([beforeOuter], "slashcode001")!;
    const beforeLinebreaks = (beforeSlashCode.children ?? []).filter((c) => c.type === "linebreak").length;

    await page.keyboard.press("Enter");
    await expect(allMenus).toHaveCount(0);
    await expect
      .poll(() => {
        const current = latestSavedNode("slashcode001");
        const breaks = (current?.children ?? []).filter((c) => c.type === "linebreak").length;
        return breaks;
      }, { timeout: 15_000 })
      .toBe(beforeLinebreaks + 1);

    const afterOuter = structuredClone(latestSavedNode("slashouter01")!);
    const afterSlashCode = findNodeById([afterOuter], "slashcode001")!;
    const afterLinebreaks = (afterSlashCode.children ?? []).filter((c) => c.type === "linebreak").length;
    expect(afterLinebreaks).toBe(beforeLinebreaks + 1);
    expect(
      (afterSlashCode.children ?? [])
        .filter((c) => c.type !== "linebreak")
        .map(nodeText)
        .join(""),
    ).toBe("/");

    // Strip the single added linebreak and verify the entire outer block JSON is otherwise identical.
    const normalizedOuter = structuredClone(afterOuter);
    const normalizedCode = findNodeById([normalizedOuter], "slashcode001")!;
    const firstBreakIdx = (normalizedCode.children ?? []).findIndex((c) => c.type === "linebreak");
    expect(firstBreakIdx).toBeGreaterThanOrEqual(0);
    normalizedCode.children?.splice(firstBreakIdx, 1);
    expect(normalizedOuter).toEqual(beforeOuter);
  });
});

function emptyCode(blockId: string) {
  return { blockId, children: [], direction: null, format: "", indent: 0, language: "", type: "mega-code-block", version: 1 };
}

async function placeCaret(code: Locator, textIndex: number, offset: number): Promise<void> {
  const apply = () => code.evaluate((element, args) => {
    const editable = element.closest("[contenteditable='true']");
    if (editable instanceof HTMLElement) editable.focus();
    const range = document.createRange();
    const texts = [...element.querySelectorAll("[data-lexical-text='true']")];
    const host = texts[args.textIndex] ?? null;
    const target = host
      ? document.createTreeWalker(host, NodeFilter.SHOW_TEXT).nextNode()
      : null;
    if (target && args.offset >= 0) range.setStart(target, Math.min(args.offset, target.textContent?.length ?? 0));
    else range.setStart(element, 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  }, { textIndex, offset });
  await apply();
  await expect.poll(async () => {
    const where = await code.evaluate((element, args) => {
      const selection = document.getSelection();
      const node = selection?.anchorNode ?? null;
      if (!node) return "none";
      const texts = [...element.querySelectorAll("[data-lexical-text='true']")];
      const host = texts[args.textIndex] ?? null;
      const target = host
        ? document.createTreeWalker(host, NodeFilter.SHOW_TEXT).nextNode()
        : null;
      if (target && args.offset >= 0) {
        const expected = Math.min(args.offset, target.textContent?.length ?? 0);
        if (node === target && selection?.anchorOffset === expected) return "inside";
        return `mismatch:${selection?.anchorOffset}/${expected}`;
      }
      if (node === element || element.contains(node)) return "inside";
      const name = node instanceof Element ? node.tagName : node.nodeName;
      return `outside:${name}:${(node.textContent ?? "").slice(0, 24)}`;
    }, { textIndex, offset });
    if (where !== "inside") await apply();
    return where;
  }).toBe("inside");
}

async function selectRange(page: Page, code: Locator, start: number, end: number): Promise<void> {
  const extend = async () => {
    await placeCaret(code, 0, start);
    for (let index = start; index < end; index += 1) await page.keyboard.press("Shift+ArrowRight");
  };
  await extend();
  await expect.poll(async () => {
    const where = await code.evaluate((element, length) => {
      const selection = document.getSelection();
      const node = selection?.anchorNode ?? null;
      const selected = selection?.toString() ?? "";
      const inside = Boolean(node && (node === element || element.contains(node)));
      if (selection && !selection.isCollapsed && inside && selected.length === length) return "selected";
      return `miss:${selection?.isCollapsed ? "collapsed" : selected}:${inside}`;
    }, end - start);
    if (where !== "selected") await extend();
    return where;
  }).toBe("selected");
}
