import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { mintSessionCookies } from "./helpers/session";

const e2eOrigin = new URL(process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3000").origin;
const csrfHeaders = { Origin: e2eOrigin };

const textNode = (value: string) => ({
  detail: 0,
  format: 0,
  mode: "normal",
  style: "",
  text: value,
  type: "text",
  version: 1,
});

const docRefNode = (targetId: string, targetTitle: string) => ({
  ref: { kind: "doc", targetId, targetTitle },
  type: "mega-ref",
  version: 1,
});

const blockRefNode = (targetDocId: string, targetBlockId: string, label: string) => ({
  blockRef: { binding: "document", label, targetBlockId, targetDocId },
  type: "mega-block-ref",
  version: 1,
});

const megaBlock = (
  blockId: string,
  children: readonly object[],
  options: { collapsed?: boolean } = {},
) => ({
  blockId,
  children,
  collapsed: options.collapsed ?? false,
  direction: null,
  format: "",
  indent: 0,
  type: "mega-block",
  variant: "text",
  version: 1,
});

function docBody(children: readonly object[]): string {
  return JSON.stringify({
    root: {
      children,
      direction: null,
      format: "",
      indent: 0,
      type: "root",
      version: 1,
    },
  });
}

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function createDoc(
  request: APIRequestContext,
  title: string,
  body: string,
): Promise<{ id: string; title: string }> {
  const response = await request.post("/api/mega/docs", {
    headers: csrfHeaders,
    data: { title, body },
  });
  if (!response.ok()) {
    throw new Error(`createDoc failed (${response.status()}): ${await response.text()}`);
  }
  const { data } = (await response.json()) as { data: { id: string; title: string } };
  return data;
}

async function deleteDoc(request: APIRequestContext, docId: string): Promise<void> {
  await request.post(`/api/mega/docs/${docId}/delete`, { headers: csrfHeaders }).catch(() => undefined);
}

async function getSessionUserId(request: APIRequestContext): Promise<string> {
  const response = await request.get("/api/auth/get-session");
  if (!response.ok()) {
    throw new Error(`get-session failed (${response.status()}): ${await response.text()}`);
  }
  const payload = (await response.json()) as { user?: { id?: string } };
  const userId = payload.user?.id;
  if (!userId) throw new Error("get-session returned no user.id");
  return userId;
}

function runPsql(sql: string, vars: Record<string, string>): void {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required in live-stack E2E for collaborator / legacy-link seeding");
  }
  const args = [databaseUrl, "-v", "ON_ERROR_STOP=1"];
  for (const [key, value] of Object.entries(vars)) {
    args.push("-v", `${key}=${value}`);
  }
  execFileSync("psql", args, {
    encoding: "utf8",
    input: sql,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function grantViewerRole(docId: string, userId: string): void {
  const collabId = `rn37_viewer_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  runPsql(
    `INSERT INTO mega_doc_collaborators (id, doc_id, user_id, role)
     VALUES (:'collab_id', :'doc_id', :'user_id', 'viewer')
     ON CONFLICT DO NOTHING;`,
    { collab_id: collabId, doc_id: docId, user_id: userId },
  );
}

function clearContextSummaryForLink(sourceDocId: string, sourceBlockId: string): void {
  runPsql(
    `UPDATE mega_content_links
     SET context_summary = NULL
     WHERE source_type = 'doc' AND source_id = :'source_id' AND source_block_id = :'source_block_id';`,
    { source_id: sourceDocId, source_block_id: sourceBlockId },
  );
}

async function installHighlightObserver(page: Page, blockId: string): Promise<void> {
  await page.evaluate((targetId) => {
    const win = window as unknown as {
      __rn37HighlightedIds?: Record<string, boolean>;
      __rn37Observer?: MutationObserver;
    };
    win.__rn37Observer?.disconnect();
    win.__rn37HighlightedIds = {};
    const recordIfHighlighted = () => {
      const el = document.querySelector(`[data-block-id="${CSS.escape(targetId)}"][data-mega-block-highlight="true"]`);
      if (el) {
        win.__rn37HighlightedIds![targetId] = true;
      }
    };
    const observer = new MutationObserver(() => {
      recordIfHighlighted();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-mega-block-highlight"],
      childList: true,
      subtree: true,
    });
    win.__rn37Observer = observer;
    recordIfHighlighted();
  }, blockId);
}

async function expectBlockHighlighted(page: Page, blockId: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((targetId) => {
          const win = window as unknown as { __rn37HighlightedIds?: Record<string, boolean> };
          if (win.__rn37HighlightedIds?.[targetId]) return true;
          return Boolean(
            document.querySelector(`[data-block-id="${CSS.escape(targetId)}"][data-mega-block-highlight="true"]`),
          );
        }, blockId),
      { timeout: 10_000 },
    )
    .toBe(true);
}

async function expectBlockInViewport(page: Page, selector: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((sel) => {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
        }, selector),
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe("workspace docs backlinks source block navigation (RN-37)", () => {
  test("RN-37-06: clicking each of two refs in the same source doc navigates to its own ?block= and shows that block", async ({
    page,
  }) => {
    await page.context().addCookies(mintSessionCookies().cookies);
    const suffix = uniqueSuffix();
    const target = await createDoc(
      page.request,
      `RN37-06 Target ${suffix}`,
      docBody([megaBlock("r3706tgt0001", [textNode("Target content")])]),
    );
    const blkA = "r3706src_a01";
    const blkB = "r3706src_b01";
    const source = await createDoc(
      page.request,
      `RN37-06 Source ${suffix}`,
      docBody([
        megaBlock("r3706par_a01", [
          textNode("Branch Alpha"),
          megaBlock(blkA, [textNode("First citation alpha "), docRefNode(target.id, target.title)]),
        ]),
        megaBlock("r3706par_b01", [
          textNode("Branch Beta"),
          megaBlock(blkB, [textNode("Second citation beta "), docRefNode(target.id, target.title)]),
        ]),
      ]),
    );

    try {
      await page.goto(`/en/workspace/docs/${target.id}`);
      const group = page.locator('[data-mega-docs="linked-ref"]').filter({ hasText: source.title });
      await expect(group).toHaveCount(1);

      // Click first item -> block A
      await group.locator('[data-mega-docs="linked-ref-item-link"]').filter({ hasText: "First citation alpha" }).click();
      await expect(page).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkA}$`));
      await expect(page.locator(`[data-mega-block][data-block-id="${blkA}"]`)).toBeVisible({ timeout: 20_000 });

      // Navigate back to target and click second item -> block B
      await page.goto(`/en/workspace/docs/${target.id}`);
      const groupAgain = page.locator('[data-mega-docs="linked-ref"]').filter({ hasText: source.title });
      await groupAgain.locator('[data-mega-docs="linked-ref-item-link"]').filter({ hasText: "Second citation beta" }).click();
      await expect(page).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkB}$`));
      await expect(page.locator(`[data-mega-block][data-block-id="${blkB}"]`)).toBeVisible({ timeout: 20_000 });
    } finally {
      await deleteDoc(page.request, source.id);
      await deleteDoc(page.request, target.id);
    }
  });

  test("RN-37-07: editor clicking backlink enters focused subtree with target marker and hides unrelated sibling", async ({
    page,
  }) => {
    await page.context().addCookies(mintSessionCookies().cookies);
    const suffix = uniqueSuffix();
    const target = await createDoc(
      page.request,
      `RN37-07 Target ${suffix}`,
      docBody([megaBlock("r3707tgt0001", [textNode("Target 07")])]),
    );
    const blkFocused = "r3707foc0001";
    const blkSibling = "r3707sib0001";
    const source = await createDoc(
      page.request,
      `RN37-07 Source ${suffix}`,
      docBody([
        megaBlock("r3707par0001", [
          textNode("Shared parent 07"),
          megaBlock(blkFocused, [textNode("Focused citation 07 "), docRefNode(target.id, target.title)]),
          megaBlock(blkSibling, [textNode("Unrelated sibling 07")]),
        ]),
      ]),
    );

    try {
      await page.goto(`/en/workspace/docs/${target.id}`);
      const itemLink = page
        .locator('[data-mega-docs="linked-ref"]')
        .filter({ hasText: source.title })
        .locator('[data-mega-docs="linked-ref-item-link"]');
      await itemLink.click();

      await expect(page).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkFocused}$`));
      const targetBlock = page.locator(`[data-mega-block][data-block-id="${blkFocused}"]`);
      const siblingBlock = page.locator(`[data-mega-block][data-block-id="${blkSibling}"]`);
      await expect(targetBlock).toBeVisible({ timeout: 20_000 });
      await expect(targetBlock).toHaveAttribute("data-mega-block-focus", "target");
      await expect(siblingBlock).toBeHidden();
    } finally {
      await deleteDoc(page.request, source.id);
      await deleteDoc(page.request, target.id);
    }
  });

  test("RN-37-08: editor clicking backlink under a collapsed ancestor shows focused block while keeping unrelated sibling hidden", async ({
    page,
  }) => {
    await page.context().addCookies(mintSessionCookies().cookies);
    const suffix = uniqueSuffix();
    const target = await createDoc(
      page.request,
      `RN37-08 Target ${suffix}`,
      docBody([megaBlock("r3708tgt0001", [textNode("Target 08")])]),
    );
    const blkFocused = "r3708foc0001";
    const blkSibling = "r3708sib0001";
    const source = await createDoc(
      page.request,
      `RN37-08 Source ${suffix}`,
      docBody([
        megaBlock(
          "r3708col0001",
          [
            textNode("Collapsed ancestor 08"),
            megaBlock(blkFocused, [textNode("Hidden focused ref 08 "), docRefNode(target.id, target.title)]),
            megaBlock(blkSibling, [textNode("Hidden unrelated sibling 08")]),
          ],
          { collapsed: true },
        ),
      ]),
    );

    try {
      await page.goto(`/en/workspace/docs/${target.id}`);
      const itemLink = page
        .locator('[data-mega-docs="linked-ref"]')
        .filter({ hasText: source.title })
        .locator('[data-mega-docs="linked-ref-item-link"]');
      await itemLink.click();

      await expect(page).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkFocused}$`));
      const targetBlock = page.locator(`[data-mega-block][data-block-id="${blkFocused}"]`);
      const siblingBlock = page.locator(`[data-mega-block][data-block-id="${blkSibling}"]`);
      await expect(targetBlock).toBeVisible({ timeout: 20_000 });
      await expect(targetBlock).toHaveAttribute("data-mega-block-focus", "target");
      await expect(siblingBlock).toBeHidden();
    } finally {
      await deleteDoc(page.request, source.id);
      await deleteDoc(page.request, target.id);
    }
  });

  test("RN-37-09: readonly viewer clicking backlink opens reader view, scrolls off-screen block into viewport, and highlights it", async ({
    browser,
  }) => {
    const authorContext = await browser.newContext({ baseURL: e2eOrigin });
    const viewerContext = await browser.newContext({ baseURL: e2eOrigin, viewport: { width: 1280, height: 720 } });
    await authorContext.addCookies(mintSessionCookies().cookies);
    await viewerContext.addCookies(mintSessionCookies().cookies);

    const suffix = uniqueSuffix();
    const target = await createDoc(
      authorContext.request,
      `RN37-09 Target ${suffix}`,
      docBody([megaBlock("r3709tgt0001", [textNode("Target 09")])]),
    );
    const blkDeep = "r3709deep001";
    const fillerBlocks = Array.from({ length: 55 }, (_, i) =>
      megaBlock(`r3709fl${String(i).padStart(5, "0")}`, [
        textNode(`Tall filler paragraph ${i + 1} to push target block far below the initial viewport fold.`),
      ]),
    );
    const source = await createDoc(
      authorContext.request,
      `RN37-09 Source ${suffix}`,
      docBody([
        ...fillerBlocks,
        megaBlock(blkDeep, [textNode("Deep offscreen citation 09 "), docRefNode(target.id, target.title)]),
      ]),
    );

    try {
      const viewerUserId = await getSessionUserId(viewerContext.request);
      grantViewerRole(source.id, viewerUserId);

      const viewerPage = await viewerContext.newPage();

      // Confirm without ?block= the block sits below the initial viewport
      await viewerPage.goto(`/en/workspace/docs/${source.id}`);
      await expect(viewerPage.locator('[data-mega-docs="reader"]')).toBeVisible({ timeout: 20_000 });
      await expect(viewerPage.locator('[data-mega-docs="editor"]')).toHaveCount(0);
      const initialTop = await viewerPage
        .locator(`[data-mega-docs="reader"] [data-block-id="${blkDeep}"]`)
        .evaluate((el) => el.getBoundingClientRect().top);
      const viewportHeight = await viewerPage.evaluate(() => window.innerHeight);
      expect(initialTop).toBeGreaterThanOrEqual(viewportHeight);

      // Navigate to target, install MutationObserver, and click backlink
      await viewerPage.goto(`/en/workspace/docs/${target.id}`);
      const itemLink = viewerPage
        .locator('[data-mega-docs="linked-ref"]')
        .filter({ hasText: source.title })
        .locator('[data-mega-docs="linked-ref-item-link"]');
      await expect(itemLink).toBeVisible({ timeout: 20_000 });
      await installHighlightObserver(viewerPage, blkDeep);
      await itemLink.click();

      await expect(viewerPage).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkDeep}$`));
      await expect(viewerPage.locator('[data-mega-docs="reader"]')).toBeVisible({ timeout: 20_000 });
      await expect(viewerPage.locator('[data-mega-docs="editor"]')).toHaveCount(0);
      await expectBlockInViewport(viewerPage, `[data-mega-docs="reader"] [data-block-id="${blkDeep}"]`);
      await expectBlockHighlighted(viewerPage, blkDeep);
    } finally {
      await deleteDoc(authorContext.request, source.id);
      await deleteDoc(authorContext.request, target.id);
      await viewerContext.close();
      await authorContext.close();
    }
  });

  test("RN-37-10: readonly viewer clicking backlink under collapsed ancestor temporarily expands it with non-zero layout, viewport intersection, and highlight", async ({
    browser,
  }) => {
    const authorContext = await browser.newContext({ baseURL: e2eOrigin });
    const viewerContext = await browser.newContext({ baseURL: e2eOrigin, viewport: { width: 1280, height: 720 } });
    await authorContext.addCookies(mintSessionCookies().cookies);
    await viewerContext.addCookies(mintSessionCookies().cookies);

    const suffix = uniqueSuffix();
    const target = await createDoc(
      authorContext.request,
      `RN37-10 Target ${suffix}`,
      docBody([megaBlock("r3710tgt0001", [textNode("Target 10")])]),
    );
    const blkCollapsedParent = "r3710col0001";
    const blkHiddenRef = "r3710hid0001";
    const fillerBlocks = Array.from({ length: 35 }, (_, i) =>
      megaBlock(`r3710fl${String(i).padStart(5, "0")}`, [textNode(`Filler block ${i + 1} before collapsed branch.`)]),
    );
    const source = await createDoc(
      authorContext.request,
      `RN37-10 Source ${suffix}`,
      docBody([
        ...fillerBlocks,
        megaBlock(
          blkCollapsedParent,
          [
            textNode("Collapsed parent 10"),
            megaBlock(blkHiddenRef, [textNode("Hidden reader citation 10 "), docRefNode(target.id, target.title)]),
          ],
          { collapsed: true },
        ),
      ]),
    );

    try {
      const viewerUserId = await getSessionUserId(viewerContext.request);
      grantViewerRole(source.id, viewerUserId);

      const viewerPage = await viewerContext.newPage();
      await viewerPage.goto(`/en/workspace/docs/${target.id}`);
      const itemLink = viewerPage
        .locator('[data-mega-docs="linked-ref"]')
        .filter({ hasText: source.title })
        .locator('[data-mega-docs="linked-ref-item-link"]');
      await expect(itemLink).toBeVisible({ timeout: 20_000 });
      await installHighlightObserver(viewerPage, blkHiddenRef);
      await itemLink.click();

      await expect(viewerPage).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkHiddenRef}$`));
      const targetLocator = viewerPage.locator(`[data-mega-docs="reader"] [data-block-id="${blkHiddenRef}"]`);
      await expect(targetLocator).toBeVisible({ timeout: 20_000 });
      const box = await targetLocator.boundingBox();
      expect(box && box.width > 0 && box.height > 0).toBe(true);
      await expectBlockInViewport(viewerPage, `[data-mega-docs="reader"] [data-block-id="${blkHiddenRef}"]`);
      await expectBlockHighlighted(viewerPage, blkHiddenRef);
    } finally {
      await deleteDoc(authorContext.request, source.id);
      await deleteDoc(authorContext.request, target.id);
      await viewerContext.close();
      await authorContext.close();
    }
  });

  test("RN-37-11: readonly temporary expand never saves doc body and reloading without ?block= preserves collapsed ancestor", async ({
    browser,
  }) => {
    const authorContext = await browser.newContext({ baseURL: e2eOrigin });
    const viewerContext = await browser.newContext({ baseURL: e2eOrigin, viewport: { width: 1280, height: 720 } });
    await authorContext.addCookies(mintSessionCookies().cookies);
    await viewerContext.addCookies(mintSessionCookies().cookies);

    const suffix = uniqueSuffix();
    const target = await createDoc(
      authorContext.request,
      `RN37-11 Target ${suffix}`,
      docBody([megaBlock("r3711tgt0001", [textNode("Target 11")])]),
    );
    const blkCollapsedParent = "r3711col0001";
    const blkHiddenRef = "r3711hid0001";
    const source = await createDoc(
      authorContext.request,
      `RN37-11 Source ${suffix}`,
      docBody([
        megaBlock(
          blkCollapsedParent,
          [
            textNode("Collapsed parent 11"),
            megaBlock(blkHiddenRef, [textNode("No-write citation 11 "), docRefNode(target.id, target.title)]),
          ],
          { collapsed: true },
        ),
      ]),
    );

    try {
      const viewerUserId = await getSessionUserId(viewerContext.request);
      grantViewerRole(source.id, viewerUserId);

      const viewerPage = await viewerContext.newPage();
      const bodySaveRequests: string[] = [];
      viewerPage.on("request", (req) => {
        const method = req.method().toUpperCase();
        if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
        const url = new URL(req.url());
        if (url.pathname.includes(`/api/mega/docs/${source.id}`) && !url.pathname.endsWith("/view")) {
          bodySaveRequests.push(`${method} ${url.pathname}`);
        }
      });

      await viewerPage.goto(`/en/workspace/docs/${target.id}`);
      const itemLink = viewerPage
        .locator('[data-mega-docs="linked-ref"]')
        .filter({ hasText: source.title })
        .locator('[data-mega-docs="linked-ref-item-link"]');
      await expect(itemLink).toBeVisible({ timeout: 20_000 });
      await itemLink.click();

      await expect(viewerPage).toHaveURL(new RegExp(`/en/workspace/docs/${source.id}\\?block=${blkHiddenRef}$`));
      await expect(viewerPage.locator(`[data-mega-docs="reader"] [data-block-id="${blkHiddenRef}"]`)).toBeVisible({
        timeout: 20_000,
      });

      // Leave the source doc page
      await viewerPage.goto("/en/workspace/docs");
      expect(bodySaveRequests).toEqual([]);

      // Reload source doc without ?block= -> ancestor remains collapsed
      await viewerPage.goto(`/en/workspace/docs/${source.id}`);
      await expect(viewerPage.locator('[data-mega-docs="reader"]')).toBeVisible({ timeout: 20_000 });
      await expect(
        viewerPage.locator(`[data-mega-docs="reader"] [data-block-id="${blkCollapsedParent}"]`),
      ).toHaveAttribute("data-collapsed", "true");
    } finally {
      await deleteDoc(authorContext.request, source.id);
      await deleteDoc(authorContext.request, target.id);
      await viewerContext.close();
      await authorContext.close();
    }
  });

  test("RN-37-12: clickable item links work for empty summary/path fallback, null-context targetBlockSummary-only, dual summary, and single context summary", async ({
    page,
  }) => {
    await page.context().addCookies(mintSessionCookies().cookies);
    const suffix = uniqueSuffix();
    const blkEmptyTarget = "r3712etg0001";
    const blkLegacyTarget = "r3712ltg0001";
    const blkDualTarget = "r3712dtg0001";
    const target = await createDoc(
      page.request,
      `RN37-12 Target ${suffix}`,
      docBody([
        megaBlock(blkEmptyTarget, []),
        megaBlock(blkLegacyTarget, [textNode("Distinct Legacy Target Summary RN3712")]),
        megaBlock(blkDualTarget, [textNode("Dual Target Summary RN3712")]),
      ]),
    );

    const blkEmptySrc = "r3712esr0001";
    const sourceEmpty = await createDoc(
      page.request,
      `Empty Ref Source RN3712 ${suffix}`,
      docBody([megaBlock(blkEmptySrc, [blockRefNode(target.id, blkEmptyTarget, "")])]),
    );

    const blkLegacySrc = "r3712lsr0001";
    const sourceLegacy = await createDoc(
      page.request,
      `Unrelated Legacy Title RN3712 ${suffix}`,
      docBody([megaBlock(blkLegacySrc, [blockRefNode(target.id, blkLegacyTarget, "Will be nulled")])]),
    );
    clearContextSummaryForLink(sourceLegacy.id, blkLegacySrc);

    const blkDualSrc = "r3712dsr0001";
    const blkSingleSrc = "r3712ssr0001";
    const sourceDualAndSingle = await createDoc(
      page.request,
      `Dual And Single Source RN3712 ${suffix}`,
      docBody([
        megaBlock(blkDualSrc, [
          textNode("Dual Context Summary RN3712"),
          blockRefNode(target.id, blkDualTarget, "Dual Target Summary RN3712"),
        ]),
        megaBlock(blkSingleSrc, [textNode("Single Context Only RN3712 "), docRefNode(target.id, target.title)]),
      ]),
    );

    try {
      // (3) Dual-summary and single-context-summary links contain their summaries inside linked-ref-item-link
      await page.goto(`/en/workspace/docs/${target.id}`);
      const dualGroup = page.locator('[data-mega-docs="linked-ref"]').filter({ hasText: sourceDualAndSingle.title });
      await expect(dualGroup).toHaveCount(1);
      const dualLink = dualGroup.locator(`a[data-mega-docs="linked-ref-item-link"][href*="block=${blkDualSrc}"]`);
      await expect(dualLink).toContainText("Dual Context Summary RN3712");
      await expect(dualLink).toContainText("Dual Target Summary RN3712");
      const singleLink = dualGroup.locator(`a[data-mega-docs="linked-ref-item-link"][href*="block=${blkSingleSrc}"]`);
      await expect(singleLink).toContainText("Single Context Only RN3712");

      // (1) Empty summary & empty path fallback uses sourceTitle and navigates to source block
      const emptyGroup = page.locator('[data-mega-docs="linked-ref"]').filter({ hasText: sourceEmpty.title });
      const emptyLink = emptyGroup.locator('[data-mega-docs="linked-ref-item-link"]');
      await expect(emptyLink).toHaveText(sourceEmpty.title);
      await emptyLink.click();
      await expect(page).toHaveURL(new RegExp(`/en/workspace/docs/${sourceEmpty.id}\\?block=${blkEmptySrc}$`));
      await expect(page.locator(`[data-mega-block][data-block-id="${blkEmptySrc}"]`)).toBeVisible({ timeout: 20_000 });

      // (2) Legacy null-context, non-empty targetBlockSummary: visible, visible text, accessible name, click navigates
      await page.goto(`/en/workspace/docs/${target.id}`);
      const legacyGroup = page.locator('[data-mega-docs="linked-ref"]').filter({ hasText: sourceLegacy.title });
      const legacyLink = legacyGroup.locator('[data-mega-docs="linked-ref-item-link"]');
      await expect(legacyLink).toBeVisible();
      await expect(legacyLink).toContainText("Distinct Legacy Target Summary RN3712");
      await expect(legacyGroup.getByRole("link", { name: /Distinct Legacy Target Summary RN3712/ })).toHaveCount(1);
      await legacyLink.click();
      await expect(page).toHaveURL(new RegExp(`/en/workspace/docs/${sourceLegacy.id}\\?block=${blkLegacySrc}$`));
      await expect(page.locator(`[data-mega-block][data-block-id="${blkLegacySrc}"]`)).toBeVisible({ timeout: 20_000 });
    } finally {
      await deleteDoc(page.request, sourceDualAndSingle.id);
      await deleteDoc(page.request, sourceLegacy.id);
      await deleteDoc(page.request, sourceEmpty.id);
      await deleteDoc(page.request, target.id);
    }
  });
});
