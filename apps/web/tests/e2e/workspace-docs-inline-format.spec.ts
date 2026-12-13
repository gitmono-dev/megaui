import { expect, test, type Locator, type Page } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test.describe.configure({ mode: "serial" });

const e2eOrigin = new URL(process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3000").origin;
const csrfHeaders = { Origin: e2eOrigin };

async function openFreshDoc(page: Page): Promise<{ id: string; editor: Locator }> {
  await page.context().addCookies(mintSessionCookies().cookies);
  const created = await page.request.post("/api/mega/docs", {
    headers: csrfHeaders,
    data: { title: `Inline format ${Date.now()}` },
  });
  if (!created.ok()) throw new Error(`create doc failed: ${created.status()} ${await created.text()}`);
  const { data: doc } = await created.json() as { data: { id: string } };
  await page.goto(`/en/workspace/docs/${doc.id}`);
  const editor = page.locator('[data-mega-docs="editor"]');
  await expect(editor).toBeVisible({ timeout: 20_000 });
  const editable = editor.locator('[contenteditable="true"]').first();
  await editable.click();
  return { id: doc.id, editor };
}

async function deleteDoc(page: Page, id: string) {
  await page.goto("/en/workspace/docs");
  const deleted = await page.request.post(`/api/mega/docs/${id}/delete`, { headers: csrfHeaders });
  expect(deleted.ok()).toBe(true);
}

test("RN-02-16 typing the last tilde strikes only the marked word", async ({ page }) => {
  const { id, editor } = await openFreshDoc(page);
  try {
    await page.keyboard.type("前 ~~文字~ 后");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("~");
    const block = editor.locator("[data-mega-block]").first();
    await expect(block).toHaveText("前 文字 后");
    const struck = block.locator(".mega-inline-strikethrough");
    await expect(struck).toHaveText("文字");
    await expect.poll(() => struck.evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain("line-through");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-02-17 bold italic text is both heavy and italic", async ({ page }) => {
  const { id, editor } = await openFreshDoc(page);
  try {
    await page.keyboard.type("__**样式**__");
    const strong = editor.locator("strong", { hasText: "样式" });
    await expect(strong).toBeVisible();
    const style = await strong.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { weight: computed.fontWeight, fontStyle: computed.fontStyle };
    });
    expect(Number(style.weight) >= 700 || style.weight === "bold").toBe(true);
    expect(style.fontStyle).toBe("italic");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-02-22 text typed after a strikethrough mark is not struck", async ({ page }) => {
  const { id, editor } = await openFreshDoc(page);
  try {
    await page.keyboard.type("前 ~~文字~~甲");
    const block = editor.locator("[data-mega-block]").first();
    await expect(block).toHaveText("前 文字甲");
    const struck = block.locator(".mega-inline-strikethrough");
    await expect(struck).toHaveText("文字");
    await expect.poll(() => struck.evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain("line-through");
    const tail = await block.evaluate((element) => {
      const marked = element.querySelector(".mega-inline-strikethrough");
      const next = marked?.nextSibling;
      const host = next instanceof Element ? next : next?.parentElement;
      return {
        text: next?.textContent ?? "",
        line: host ? getComputedStyle(host).textDecorationLine : "",
      };
    });
    expect(tail.text).toBe("甲");
    expect(tail.line).not.toContain("line-through");
  } finally {
    await deleteDoc(page, id);
  }
});

type ContentNode = { type?: string; text?: string; format?: number; children?: ContentNode[] };

function textNodes(node: ContentNode | undefined, found: ContentNode[] = []): ContentNode[] {
  if (!node) return found;
  if (node.type === "text") found.push(node);
  for (const child of node.children ?? []) textNodes(child, found);
  return found;
}

function versionBody(unique: string, sharedFormat: number): string {
  return JSON.stringify({
    root: {
      type: "root",
      version: 1,
      children: [{
        type: "mega-block",
        version: 1,
        blockId: "sameblock001",
        variant: "text",
        collapsed: false,
        children: [
          { type: "text", version: 1, text: unique, detail: 0, format: 0, mode: "normal", style: "" },
          { type: "text", version: 1, text: "同段", detail: 0, format: sharedFormat, mode: "normal", style: "" },
        ],
      }],
    },
  });
}

async function seedVersions(page: Page): Promise<string> {
  await page.context().addCookies(mintSessionCookies().cookies);
  const created = await page.request.post("/api/mega/docs", {
    headers: csrfHeaders,
    data: { title: `Inline versions ${Date.now()}`, body: versionBody("版本一独有", 2) },
  });
  if (!created.ok()) throw new Error(`create doc failed: ${created.status()} ${await created.text()}`);
  const { data: doc } = await created.json() as { data: { id: string; botWriteEpoch?: number } };
  const saved = await page.request.post(`/api/mega/docs/${doc.id}/save`, {
    headers: csrfHeaders,
    data: {
      body: versionBody("最新独有", 4),
      summary: "Latest formatted snapshot",
      expectedBotWriteEpoch: doc.botWriteEpoch ?? 1,
    },
  });
  if (!saved.ok()) throw new Error(`save doc failed: ${saved.status()} ${await saved.text()}`);
  return doc.id;
}

test("RN-33-12 a saved strikethrough mark is lined through in the reader", async ({ page }) => {
  const { id } = await openFreshDoc(page);
  const word = `rn33s${Date.now()}`;
  try {
    const saved = page.waitForRequest((request) => {
      if (request.method() !== "POST" || !request.url().includes(`/api/mega/docs/${id}/save`)) return false;
      const payload = request.postDataJSON() as { body?: string };
      if (!payload.body) return false;
      const parsed = JSON.parse(payload.body) as { root?: ContentNode };
      return textNodes(parsed.root).some((node) => node.text === word && ((node.format ?? 0) & 4) === 4 && !node.text.includes("~"));
    });
    await page.keyboard.type(`~~${word}~~`);
    const request = await saved;
    const response = await request.response();
    expect(response?.ok()).toBe(true);
    await response!.finished();
    await page.goto(`/en/workspace/docs/${id}?v=0`);
    const reader = page.locator('[data-mega-content="reader"]');
    const struck = reader.locator(".mega-inline-strikethrough", { hasText: word });
    await expect(struck).toBeVisible();
    await expect.poll(() => struck.evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain("line-through");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-33-13 bold italic text is heavy and italic in the reader", async ({ page }) => {
  const { id } = await openFreshDoc(page);
  try {
    const body = JSON.stringify({
      root: {
        type: "root",
        version: 1,
        children: [{
          type: "mega-block",
          version: 1,
          blockId: "bothblock001",
          variant: "text",
          collapsed: false,
          children: [{ type: "text", version: 1, text: "样式", detail: 0, format: 3, mode: "normal", style: "" }],
        }],
      },
    });
    const saved = await page.request.post(`/api/mega/docs/${id}/save`, {
      headers: csrfHeaders,
      data: { body, expectedBotWriteEpoch: 1 },
    });
    expect(saved.ok()).toBe(true);
    await page.goto(`/en/workspace/docs/${id}?v=0`);
    const strong = page.locator('[data-mega-content="reader"] strong', { hasText: "样式" });
    await expect(strong).toBeVisible();
    const style = await strong.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { weight: computed.fontWeight, fontStyle: computed.fontStyle };
    });
    expect(Number(style.weight) >= 700 || style.weight === "bold").toBe(true);
    expect(style.fontStyle).toBe("italic");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-33-15 opening a snapshot keeps the page and shows that version", async ({ page }) => {
  const id = await seedVersions(page);
  try {
    await page.goto(`/en/workspace/docs/${id}?v=2`);
    await page.evaluate(() => { (window as Window & { __rn33Stay?: number }).__rn33Stay = 1; });
    await page.getByRole("link", { name: "View version 1 snapshot" }).click();
    await expect.poll(() => page.evaluate(() => (window as Window & { __rn33Stay?: number }).__rn33Stay)).toBe(1);
    const reader = page.locator('[data-mega-content="reader"]');
    await expect(reader).toContainText("版本一独有");
    await expect(reader).not.toContainText("最新独有");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-33-16 going back returns the latest snapshot without reloading", async ({ page }) => {
  const id = await seedVersions(page);
  try {
    await page.goto(`/en/workspace/docs/${id}`);
    await page.getByRole("link", { name: "View version 2 snapshot" }).click();
    await expect(page.locator('[data-mega-content="reader"]')).toContainText("最新独有");
    await page.evaluate(() => { (window as Window & { __rn33Stay?: number }).__rn33Stay = 1; });
    await page.getByRole("link", { name: "View version 1 snapshot" }).click();
    await expect(page.locator('[data-mega-content="reader"]')).toContainText("版本一独有");
    await page.goBack();
    await expect(page).toHaveURL(`/en/workspace/docs/${id}?v=2`);
    await expect.poll(() => page.evaluate(() => (window as Window & { __rn33Stay?: number }).__rn33Stay)).toBe(1);
    const article = page.locator('[data-mega-docs="article"]');
    await expect(article).toContainText("最新独有");
    await expect(article).not.toContainText("版本一独有");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-33-17 a snapshot's shared text is italic and not struck", async ({ page }) => {
  const id = await seedVersions(page);
  try {
    await page.goto(`/en/workspace/docs/${id}?v=2`);
    await page.getByRole("link", { name: "View version 1 snapshot" }).click();
    const shared = page.locator('[data-mega-content="reader"] [data-block-id="sameblock001"] em', { hasText: "同段" });
    await expect(shared).toBeVisible();
    const style = await shared.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { fontStyle: computed.fontStyle, line: computed.textDecorationLine };
    });
    expect(style.fontStyle).toBe("italic");
    expect(style.line).not.toContain("line-through");
  } finally {
    await deleteDoc(page, id);
  }
});

test("RN-33-18 the latest snapshot's shared text is struck and not italic", async ({ page }) => {
  const id = await seedVersions(page);
  try {
    await page.goto(`/en/workspace/docs/${id}`);
    await page.getByRole("link", { name: "View version 2 snapshot" }).click();
    await expect(page.locator('[data-mega-content="reader"]')).toContainText("最新独有");
    await page.getByRole("link", { name: "View version 1 snapshot" }).click();
    await expect(page.locator('[data-mega-content="reader"]')).toContainText("版本一独有");
    await page.goBack();
    await expect(page).toHaveURL(`/en/workspace/docs/${id}?v=2`);
    const shared = page.locator('[data-mega-docs="article"] .mega-inline-strikethrough', { hasText: "同段" });
    await expect(shared).toBeVisible();
    const style = await shared.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { fontStyle: computed.fontStyle, line: computed.textDecorationLine };
    });
    expect(style.line).toContain("line-through");
    expect(style.fontStyle).not.toBe("italic");
  } finally {
    await deleteDoc(page, id);
  }
});
