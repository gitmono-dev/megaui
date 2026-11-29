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
});
