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
