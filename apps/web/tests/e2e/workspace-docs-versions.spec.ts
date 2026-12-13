import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

const e2eOrigin = new URL(process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3000").origin;
const csrfHeaders = { Origin: e2eOrigin };

for (const locale of ["en", "zh-CN"] as const) {
  test(`${locale}: saves explicit versions independently of autosave, with no document status`, async ({ page, context }) => {
    await context.addCookies(mintSessionCookies().cookies);
    const created = await page.request.post("/api/mega/docs", { headers: csrfHeaders, data: { title: `Versions ${locale} ${Date.now()}` } });
    expect(created.ok()).toBe(true);
    const { data: doc } = await created.json();
    const api = `/api/mega/docs/${doc.id}`;
    const path = `/${locale}/workspace/docs/${doc.id}`;
    const save = page.getByRole("button", { name: locale === "en" ? "Save version" : "保存版本", exact: true });
    const article = page.locator('[data-mega-docs="article"]');
    const editor = page.locator('[data-mega-docs="editor"] [contenteditable="true"]').first();
    const read = async () => (await (await page.request.get(api)).json()).data;
    async function noLifecycle() {
      await expect(article).toBeVisible();
      await expect(article.getByText(/^(Draft|Published|草稿|已发布)$/)).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^(Publish|Return to draft|发布|撤回为草稿)$/ })).toHaveCount(0);
    }
    try {
      expect(doc).not.toHaveProperty("status");
      expect(doc.versions).toHaveLength(1);
      await page.goto(path);
      await noLifecycle();
      await expect(save).toBeEnabled();
      await editor.click();
      await page.keyboard.type("Latest content before snapshot");
      await save.click();
      await expect.poll(async () => (await read()).versions.length).toBe(2);
      const saved = await read();
      expect(saved).not.toHaveProperty("status");
      expect(saved.versions[0].body).toContain("Latest content before snapshot");
      await editor.click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.type(" live edit after snapshot");
      await expect.poll(async () => (await read()).body).toContain("live edit after snapshot");
      const edited = await read();
      expect(edited.versions).toEqual(saved.versions);
      expect(edited).not.toHaveProperty("status");
      await page.reload();
      await expect(editor).toContainText("live edit after snapshot");
      await noLifecycle();
      await save.click();
      await expect.poll(async () => (await read()).versions.length).toBe(3);
      await page.goto(path + "?v=2");
      await noLifecycle();
      await expect(article).toContainText("Latest content before snapshot");
      await expect(article).not.toContainText("live edit after snapshot");
      await expect(save).toHaveCount(0);
      await page.route("**" + api, async route => {
        const response = await route.fetch();
        const body = await response.json();
        body.data.canEdit = false;
        await route.fulfill({ response, json: body });
      });
      await page.goto(path);
      await noLifecycle();
      await expect(article).toContainText("live edit after snapshot");
      await expect(save).toHaveCount(0);
      await expect(page.locator('[data-mega-docs="editor"]')).toHaveCount(0);
    } finally {
      await page.goto(`/${locale}/workspace/docs`);
      expect((await page.request.post(api + "/delete", { headers: csrfHeaders })).ok()).toBe(true);
    }
  });
}

test("failed version saves retain edits and allow retry without extra snapshots", async ({ page, context }) => {
  await context.addCookies(mintSessionCookies().cookies);
  const { data: doc } = await (await page.request.post("/api/mega/docs", { headers: csrfHeaders, data: { title: `Version failure ${Date.now()}` } })).json();
  const api = `/api/mega/docs/${doc.id}`;
  const save = page.getByRole("button", { name: "Save version", exact: true });
  const read = async () => (await (await page.request.get(api)).json()).data;
  let attempts = 0;
  await page.route("**" + api + "/save", async route => {
    if (route.request().postDataJSON().summary) {
      attempts++;
      await route.fulfill({ status: 503, json: { ok: false, error: { code: "MEGA_INTERNAL_ERROR", message: "Unavailable" } } });
    } else await route.continue();
  });
  try {
    await page.goto(`/en/workspace/docs/${doc.id}`);
    const editor = page.locator('[data-mega-docs="editor"] [contenteditable="true"]').first();
    await expect(save).toBeEnabled();
    await editor.click();
    await page.keyboard.type("Do not lose this edit");
    await save.click();
    await expect(page.getByText("Could not save the version. Please try again.", { exact: true })).toBeVisible();
    expect(attempts).toBe(1);
    expect((await read()).versions).toHaveLength(1);
    await expect(editor).toContainText("Do not lose this edit");
    await page.unroute("**" + api + "/save");
    await save.click();
    await expect.poll(async () => (await read()).versions.length).toBe(2);
    expect((await read()).versions[0].body).toContain("Do not lose this edit");
  } finally {
    await page.goto("/en/workspace/docs");
    expect((await page.request.post(api + "/delete", { headers: csrfHeaders })).ok()).toBe(true);
  }
});
