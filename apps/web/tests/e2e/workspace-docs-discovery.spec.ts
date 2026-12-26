import { test, expect, type Page } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";
import {
  lexicalDocumentWithBlockTree,
  lexicalDocumentWithText,
} from "./helpers/workspace-docs-roam-fixture";

const origin = new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:3000").origin;
const headers = { Origin: origin };
const library = "/en/workspace/docs";
const unique = () => "Discovery " + crypto.randomUUID();
const editor = '[data-mega-docs="article"] [contenteditable=true]';
function body(text: string, blockId = "Discovery001") {
  return lexicalDocumentWithText(text).replace("roam-text-block", blockId);
}
async function create(page: Page, title: string, body?: string) {
  const res = await page.request.post("/api/mega/docs", { headers, data: { title, body } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).data as { id: string; body: string; title: string };
}
async function read(page: Page, id: string) {
  return (await (await page.request.get("/api/mega/docs/" + id)).json()).data.body as string;
}

test.beforeEach(async ({ context, page }) => {
  await context.addCookies(mintSessionCookies().cookies);
  await page.setViewportSize({ width: 1620, height: 975 });
});

test("find a body block, open another page with Shift, edit, collapse and restore", async ({
  page,
}) => {
  const phrase = unique();
  const a = await create(page, unique(), body("Owner text"));
  const b = await create(page, unique(), body(phrase));
  await page.goto(library + "/" + a.id);
  await expect(page.locator(editor)).toContainText("Owner text");
  await page.getByRole("button", { name: /Find or create/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill(phrase);
  const option = dialog.getByRole("option").filter({ hasText: b.title });
  await expect(option).toContainText(phrase);
  await option.click({ modifiers: ["Shift"] });
  const panel = page.locator('[data-mega-docs="page-panel"]');
  await expect(panel.locator("[contenteditable=true]")).toContainText(phrase);
  await panel.locator("[contenteditable=true]").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" edited");
  await expect.poll(() => read(page, b.id)).toContain(" edited");
  expect(await read(page, a.id)).not.toContain(" edited");
  await panel.getByRole("button", { name: "Collapse panel" }).click();
  await expect(panel.locator("[contenteditable=true]")).toBeHidden();
  await panel.getByRole("button", { name: "Expand panel" }).click();
  await page.getByRole("button", { name: "Save workspace" }).click();
  await panel.getByRole("button", { name: /close/i }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Restore panels" }).click();
  await expect(panel).toContainText("edited");
  await page.goto(library);
  await page.locator('[data-mega-docs="search"]').fill(phrase);
  const hit = page.locator('[data-mega-docs="block-hits"] a').filter({ hasText: phrase });
  await expect(hit).toContainText(b.title);
  await hit.click();
  await expect(page).toHaveURL(new RegExp(b.id + "\\?block=Discovery001"));
});

test("daily note opens once, list and command search do not duplicate a page", async ({ page }) => {
  await page.goto(library);
  await page.getByRole("button", { name: "Daily note", exact: true }).click();
  await expect(page.locator('[data-mega-docs="detail-title"]')).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  const day = page.url();
  await page.goto(library);
  await page.getByRole("button", { name: "Daily note", exact: true }).click();
  await expect(page).toHaveURL(day);
  await page.goto(library);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator('[data-mega-docs="list"]')).toBeVisible();
  const title = unique();
  await page.getByRole("button", { name: /Find or create/ }).click();
  await page.getByRole("dialog").getByRole("textbox").fill(title);
  await page.getByRole("option").filter({ hasText: title }).click();
  await expect(page.locator('[data-mega-docs="detail-title"]')).toHaveText(title);
  const first = page.url();
  await page.goto(library);
  await page.locator('[data-mega-docs="search"]').fill(title);
  await page.locator('[data-mega-docs="search"]').press("Enter");
  await expect(page).toHaveURL(first);
});

test("link a single mention then preview remaining matches, filter backlinks and jump", async ({
  page,
}) => {
  const target = await create(page, unique());
  const source = await create(
    page,
    unique(),
    body("first " + target.title + " and " + target.title),
  );
  await page.goto(library + "/" + target.id);
  const incoming = page.locator('[data-mega-docs="incoming"]');
  await incoming.locator("summary").click();
  const single = incoming.getByRole("button", { name: "Link", exact: true });
  await expect(single).toHaveCount(2);
  await single.first().click();
  await expect(single).toHaveCount(1);
  await incoming.getByRole("button", { name: "Undo linking" }).click();
  await expect(single).toHaveCount(2);
  await single.last().click();
  await expect(single).toHaveCount(1);
  await incoming.getByRole("button", { name: "Preview all" }).click();
  await incoming.getByRole("button", { name: /Link selected/ }).click();
  await expect(incoming.locator("summary")).toContainText("· 0");
  await expect
    .poll(async () => ((await read(page, source.id)).match(/mega-ref/g) ?? []).length)
    .toBe(2);
  const linked = page.locator('[data-mega-docs="linked-refs"]');
  await linked.getByRole("searchbox").fill("absent string");
  await expect(linked.getByRole("status")).toHaveText("0 / 2");
  await linked.getByRole("button", { name: "Clear filter" }).click();
  await expect(linked.locator('[data-mega-docs="linked-ref-item"]')).toHaveCount(2);
  await linked.getByRole("button", { name: "Edit source here" }).first().click();
  const embedded = linked.locator('[data-inline-editor] [contenteditable=true]');
  await expect(embedded).toContainText("first");
  await embedded.click();
  await page.keyboard.press("Home");
  await page.keyboard.type("Edited here ");
  await expect.poll(() => read(page, source.id)).toContain("Edited here");
  expect(await read(page, target.id)).not.toContain("Edited here");
  await linked.getByRole("button", { name: "Finish editing" }).click();
  await linked.locator('[data-mega-docs="linked-ref-item-link"]').first().click();
  await expect(page).toHaveURL(new RegExp(source.id));
});

test("properties, AND query and arithmetic render without evaluating scripts", async ({ page }) => {
  const status = unique();
  const source = await create(page, unique(), body("Status:: " + status));
  const root = JSON.parse(body("{{calc: 4 + 5}}"));
  root.root.children.push(
    JSON.parse(
      body(
        '{{query: {and: page:"' + source.title + '" Status::"' + status + '"}}}',
        "Discovery002",
      ),
    ).root.children[0],
  );
  const view = await create(page, unique(), JSON.stringify(root));
  await page.goto(library + "/" + view.id);
  await expect(page.locator('[data-doc-widget="calc"] output')).toContainText("= 9");
  await expect(page.locator('[data-doc-widget="query"]')).toContainText(status);
});

test("Roam movement moves the entire subtree and a soft break does not split a block", async ({
  page,
}) => {
  const tree = JSON.parse(lexicalDocumentWithBlockTree());
  const [parent, sibling] = tree.root.children;
  parent.blockId = "Discovery001";
  parent.children[1].blockId = "Discovery002";
  sibling.blockId = "Discovery003";
  const doc = await create(page, unique(), JSON.stringify(tree));
  await page.goto(library + "/" + doc.id);
  await page.getByRole("button", { name: /Find or create/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Roam keys/ }).click();
  await page.keyboard.press("Escape");
  const block = page.locator(editor + ' [data-block-id="Discovery001"]');
  await block.locator("span").first().click();
  await page.keyboard.press("Control+Shift+ArrowDown");
  await expect(page.locator(editor + " > [data-block-id]").first()).toHaveAttribute(
    "data-block-id",
    "Discovery003",
  );
  await expect(block.locator('[data-block-id="Discovery002"]')).toHaveCount(1);
  await page.keyboard.press("Shift+Enter");
  await expect(page.locator(editor + " [data-block-id]")).toHaveCount(3);
  await page.keyboard.press("Control+.");
  await expect(page).toHaveURL(/block=Discovery001/);
  await page.keyboard.press("Control+,");
  await expect(page).not.toHaveURL(/block=/);
});

function outline() {
  return lexicalDocumentWithBlockTree()
    .replaceAll("roam-focus-block", "Discovery001")
    .replaceAll("roam-focused-child", "Discovery002")
    .replaceAll("roam-hidden-sibling", "Discovery003");
}

for (const same of [false, true]) {
  test(
    "embed views write only to the " + (same ? "same" : "other") + " source page",
    async ({ page }) => {
      const source = await create(page, unique(), outline());
      const host = same ? source : await create(page, unique(), body("host", "Discovery004"));
      const data = JSON.parse(host.body);
      const row = JSON.parse(body("", "Discovery005")).root.children[0];
      row.children = [
        {
          type: "mega-embed",
          version: 1,
          text: "{{[[embed]]: ((Discovery002))}}",
          targetDocId: source.id,
        },
      ];
      const link = JSON.parse(body("", "Discovery006")).root.children[0];
      link.children = [
        {
          type: "mega-block-ref",
          version: 1,
          blockRef: {
            targetDocId: source.id,
            targetBlockId: "Discovery002",
            label: "Focused child",
            status: "ok",
            binding: "document",
          },
        },
      ];
      data.root.children.push(row, link);
      const save = await page.request.post("/api/mega/docs/" + host.id + "/save", {
        headers,
        data: { body: JSON.stringify(data), expectedBotWriteEpoch: 1 },
      });
      expect(save.ok()).toBe(true);
      await page.goto(library + "/" + host.id);
      const preview = page
        .locator('[data-target-block="Discovery002"][data-mega-content="embed-block"]')
        .first();
      await expect(preview).toContainText("Focused child");
      const views = preview.locator('[data-mega-content="embed-views"]').first();
      await views.locator("summary").click();
      await views.getByRole("button", { name: "Path" }).click();
      await expect(preview).toContainText("Focused block");
      await views.locator("summary").click();
      await views.getByRole("button", { name: "Children" }).click();
      await expect(preview).toContainText("∅");
      await views.locator("summary").click();
      await views.getByRole("button", { name: "Block" }).click();
      await views.getByRole("button", { name: "Edit source here" }).click();
      const mirror = preview.locator("[data-inline-editor] [contenteditable=true]").first();
      await expect(mirror).toContainText("Focused child");
      const target = mirror.locator('[data-block-id="Discovery002"]').first();
      await target.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" revised");
      await expect(target).toContainText("Focused child revised");
      await expect.poll(() => read(page, source.id)).toContain("Focused child revised");
      if (!same) {
        const hostBody = await read(page, host.id);
        expect(hostBody).not.toContain(" revised");
        expect(JSON.parse(hostBody).root.children[0].children[0].text).toBe("host");
      }
      const chip = page.locator(editor + ' [data-mega-content="block-ref"]').first();
      await expect(chip).toContainText("Focused child revised");
      await views.getByRole("button", { name: "Finish editing" }).click();
      await expect(preview).toContainText("Focused child revised");
      await page.reload();
      await expect(chip).toContainText("Focused child revised");
      await expect(preview).toContainText("Focused child revised");
    },
  );
}

test("namespace, alias and cross-tab rename keep code text intact", async ({ page, context }) => {
  const before = unique(),
    after = unique();
  const target = await create(page, "Projects/" + before);
  const data = JSON.parse(body(""));
  const ref = {
    type: "mega-ref",
    version: 1,
    ref: { kind: "doc", targetTitle: target.title, targetId: target.id },
  };
  const text = data.root.children[0].children[0];
  data.root.children[0].children = [
    ref,
    { ...text, text: " and " },
    { ...ref, ref: { ...ref.ref, alias: "Fixed caption" } },
    { ...text, text: target.title, format: 16 },
  ];
  const host = await create(page, unique(), JSON.stringify(data));
  await page.goto(library + "/" + host.id);
  const refs = page.locator(editor + ' [data-mega-content="ref"]');
  await expect(refs.first()).toHaveText(target.title);
  await expect(refs.last()).toHaveText("Fixed caption");
  const other = await context.newPage();
  await other.goto(library + "/" + target.id);
  const title = other.locator('[data-mega-docs="rename-entry"]');
  await title.click();
  const input = other.locator('[data-mega-docs="rename-input"]');
  await input.fill("Projects/" + after);
  await input.press("Enter");
  await expect(refs.first()).toHaveText("Projects/" + after);
  await expect(refs.last()).toHaveText("Fixed caption");
  await expect(page.locator(editor)).toContainText(target.title);
  await other.close();
});

test("template copies a nested subtree with fresh ids and the original stays unchanged", async ({
  page,
}) => {
  const name = unique();
  const original = await create(
    page,
    unique(),
    outline().replace("Focused block", "template:: " + name),
  );
  const host = await create(page, unique());
  await page.goto(library + "/" + host.id);
  await page.locator(editor).click();
  await page.keyboard.type(";;");
  const menu = page.getByRole("listbox", { name: "Template", exact: true });
  await expect(menu).toBeVisible();
  await expect.poll(() => menu.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(200);
  await page.keyboard.type(name);
  const option = page.getByRole("option").filter({ hasText: name });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator(editor)).toContainText("Focused child");
  await expect.poll(() => read(page, host.id)).toContain("Focused child");
  expect(await read(page, host.id)).not.toContain("Discovery002");
  expect(await read(page, original.id)).toBe(original.body);
});

test("JSON import previews a selection, remaps references and exports only the chosen document", async ({
  page,
}) => {
  const name = unique(),
    other = unique();
  await page.goto(library);
  await page.getByRole("button", { name: "List", exact: true }).click();
  const transfer = page.locator("details").filter({ hasText: "Import JSON" });
  await transfer.locator("summary").click();
  await transfer.locator("input[type=file]").setInputFiles({
    name: "library.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        {
          uid: "first",
          title: name,
          children: [{ uid: "from", string: "[[" + other + "]] ((to))" }],
        },
        { uid: "another", title: other, children: [{ uid: "to", string: "Second page" }] },
      ]),
    ),
  });
  await expect(transfer).toContainText(other);
  await transfer.getByRole("button", { name: "Import as new documents" }).click();
  await expect(transfer).toContainText("Pages imported · 2");
  const row = page.getByRole("row").filter({ hasText: name });
  await row.getByRole("checkbox").check();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export selected/ }).click();
  const file = await download;
  const pages = JSON.parse(
    await (await import("node:fs/promises")).readFile(await file.path(), "utf8"),
  ).pages;
  expect(pages).toHaveLength(1);
  expect(pages[0].title).toBe(name);
  expect(pages[0].body).not.toContain('"targetDocId":"another"');
  await row.getByRole("link", { name, exact: true }).click();
  await expect(page.locator(editor)).toContainText("Second page");
});

test("main, two local block views and another page coexist and restore on a narrow screen", async ({
  page,
}) => {
  const host = await create(page, unique(), outline());
  const other = await create(page, unique(), body("standalone"));
  await page.goto(
    library + "/" + host.id + "?" + new URLSearchParams({ panel: JSON.stringify([other.id]) }),
  );
  const main = page.locator(editor).first();
  for (const id of ["Discovery001", "Discovery002"]) {
    await main
      .locator('[data-block-id="' + id + '"] > span')
      .first()
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in sidebar" }).click();
  }
  const blocks = page.locator('[data-mega-docs="sidebar-editor"]');
  await expect(blocks).toHaveCount(2);
  await expect(page.locator('[data-mega-docs="page-panel"]')).toContainText("standalone");
  await blocks.first().locator('[data-block-id="Discovery002"]').click();
  await page.keyboard.press("End");
  await page.keyboard.type(" shared");
  await expect(blocks.last()).toContainText("Focused child shared");
  await expect(main).toContainText("Focused child shared");
  await page.getByRole("button", { name: "Save workspace" }).click();
  await page.goto(library + "/" + host.id);
  await page.getByRole("button", { name: "Restore panels" }).click();
  await expect(blocks).toHaveCount(2);
  await page.setViewportSize({ width: 640, height: 850 });
  await expect(page.locator('[data-mega-docs="split-pane"]')).toHaveCSS("flex-direction", "column");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(640);
  await expect.poll(() => read(page, host.id)).toContain("shared");
});

test("copy a whole selection across parents to another page, remap ids and undo once", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  const source = await create(page, unique(), outline());
  const target = await create(page, unique(), body("Destination", "Discovery004"));
  await page.goto(library + "/" + source.id);
  const root = page.locator(editor);
  await root.locator('[data-block-id="Discovery001"] > span').first().click();
  await root.evaluate((element) => {
    const select = (id: string) =>
      element.querySelector('[data-block-id="' + id + '"] > [data-lexical-text]')!.firstChild!;
    const range = document.createRange(),
      start = select("Discovery001"),
      end = select("Discovery003");
    range.setStart(start, 0);
    range.setEnd(end, end.textContent!.length);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.toString()))
    .toContain("Hidden sibling");
  await page.keyboard.press("ControlOrMeta+c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("Focused child");
  await page.goto(library + "/" + target.id);
  await root.locator('[data-block-id="Discovery004"]').click();
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+v");
  const rows = root.locator(":scope > [data-block-id]");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1).locator("[data-block-id]")).toContainText("Focused child");
  await expect(rows.nth(2)).toHaveText("Hidden sibling");
  await expect.poll(() => read(page, target.id)).toContain("Focused child");
  expect(await read(page, target.id)).not.toMatch(/Discovery00[123]/);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Destination");
  await expect.poll(() => read(page, target.id)).not.toContain("Focused child");
  expect(await read(page, source.id)).toBe(source.body);
});

test("keyboard enters the first and last block, ignores composition and restores the caret", async ({
  page,
}) => {
  const doc = await create(page, unique(), outline());
  await page.goto(library + "/" + doc.id);
  const root = page.locator(editor);
  await expect(root).toContainText("Focused block");
  const position = () =>
    page.evaluate(() => {
      const selection = window.getSelection();
      return [
        selection?.anchorNode?.parentElement
          ?.closest("[data-block-id]")
          ?.getAttribute("data-block-id"),
        selection?.anchorOffset,
      ];
    });
  const blur = () =>
    page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.getSelection()?.removeAllRanges();
    });
  await blur();
  await page.keyboard.press("Control+Enter");
  await expect(root).toBeFocused();
  await page.keyboard.insertText("头");
  await expect(root.locator('[data-block-id="Discovery001"]')).toContainText("头Focused block");
  await blur();
  await page.keyboard.press("Control+Shift+Enter");
  await page.keyboard.insertText("尾");
  await expect(root.locator('[data-block-id="Discovery003"]')).toContainText("Hidden sibling尾");
  await root.dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(root.locator("[data-block-id]")).toHaveCount(3);
  await page.keyboard.press("ArrowLeft");
  const caret = await position();
  await page.keyboard.press("Control+.");
  await expect(page).toHaveURL(/block=Discovery003/);
  await page.keyboard.press("Control+,");
  await expect(page).not.toHaveURL(/block=/);
  await expect.poll(position).toEqual(caret);
});

test("MathML, counts, diagrams, timer and opt-in media do not run third-party content", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/example\.invalid|uploads\/preview/.test(r.url())) requests.push(r.url());
  });
  const data = JSON.parse(outline().replace("Focused block", "{{word-count}}"));
  const add = (value: string, id: number) =>
    data.root.children.push(JSON.parse(body(value, "Component" + id)).root.children[0]);
  add("$$\\frac{x^2}{\\sqrt{y}}$$", 101);
  add("{{timer}}", 102);
  add("{{pomo: 25}}", 103);
  add("{{diagram: A --> B; B --> C}}", 104);
  add("{{video: https://example.invalid/pixel}}", 105);
  add("{{video: /uploads/preview.mp4}}", 106);
  add("{{callout: Hint}}", 107);
  add("{{pdf: /uploads/preview.pdf}}", 108);
  const board = JSON.parse(outline().replace("Focused block", "{{kanban}}")).root.children[0];
  board.blockId = "Component109";
  board.children[1].blockId = "Component110";
  board.children[1].children.push(JSON.parse(body("Task card", "Component111")).root.children[0]);
  data.root.children.push(board);
  const doc = await create(page, unique(), JSON.stringify(data));
  await page.goto(library + "/" + doc.id);
  await expect(page.locator('[data-doc-widget="word-count"] output')).toContainText("· 2");
  await expect(page.locator("math mfrac msup")).toHaveCount(1);
  await expect(page.locator("math mfrac msqrt")).toHaveCount(1);
  await expect(page.locator('[data-doc-widget="pomo"] output')).toHaveText("25:00");
  const timer = page.locator('[data-doc-widget="timer"]');
  await timer.getByRole("button", { name: "Start" }).click();
  await expect(timer.locator("output")).not.toHaveText("0:00");
  await timer.getByRole("button", { name: "Reset" }).click();
  await expect(timer.locator("output")).toHaveText("0:00");
  await expect(page.locator('[data-doc-widget="diagram"] figure > div')).toHaveCount(2);
  await page.locator('[data-doc-widget="callout"] summary').click();
  await expect(page.locator('[data-doc-widget="callout"] details')).not.toHaveAttribute("open", "");
  await expect(page.locator('[data-doc-widget="video"]').first()).toContainText("Only local");
  expect(requests).toEqual([]);
  await page.route("**/uploads/preview.mp4", (r) => r.fulfill({ status: 404 }));
  await expect(page.locator('[data-doc-widget="kanban"]')).toContainText("Task card");
  const video = page.locator('[data-doc-widget="video"]').last();
  await video.getByRole("button", { name: "Load attachment" }).click();
  await expect.poll(() => requests).toEqual([origin + "/uploads/preview.mp4"]);
  await expect(video.getByRole("alert")).toBeVisible();
  await page.route("**/uploads/preview.pdf", (r) =>
    r.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4\n%%EOF" }),
  );
  const pdf = page.locator('[data-doc-widget="pdf"]');
  await pdf.getByRole("button").click();
  await expect(pdf.getByRole("link", { name: /PDF/ })).toHaveAttribute("href", /^blob:/);
  await expect(pdf.locator("iframe")).toHaveAttribute("sandbox", "");
  await pdf.getByRole("button").click();
  await expect(pdf.locator("iframe")).toHaveCount(0);
  expect(requests).toEqual([origin + "/uploads/preview.mp4", origin + "/uploads/preview.pdf"]);
});

test("library counts occurrences and sorts, task navigation keeps the source block", async ({
  page,
}) => {
  const target = await create(page, unique(), body("Text"));
  const data = JSON.parse(outline());
  const [first, second] = data.root.children;
  const ref = {
    type: "mega-ref",
    version: 1,
    ref: { kind: "doc", targetTitle: target.title, targetId: target.id },
  };
  first.children.unshift({ type: "mega-roam-macro", text: "{{[[TODO]]}}", version: 1 }, ref, ref);
  second.children.unshift({ type: "mega-roam-macro", text: "{{[[DONE]]}}", version: 1 });
  const doc = await create(page, unique(), JSON.stringify(data));
  await page.goto(library);
  await page.getByRole("button", { name: "List", exact: true }).click();
  const list = page.locator('[data-mega-docs="list"]');
  await expect(
    list.getByRole("row").filter({ hasText: target.title }).locator("td").nth(2),
  ).toHaveText("2");
  const mentions = list.getByRole("columnheader").filter({ hasText: "Mentions" });
  await mentions.getByRole("button").click();
  await expect(mentions).toHaveAttribute("aria-sort", "ascending");
  await mentions.getByRole("button").click();
  await expect(mentions).toHaveAttribute("aria-sort", "descending");
  await page.locator('[data-nav="tasks"]').click();
  const hits = page.locator('[data-mega-docs="block-hits"] a').filter({ hasText: doc.title });
  await expect(hits).toHaveCount(1);
  await page.getByLabel("Include completed").check();
  await expect(hits).toHaveCount(2);
  await hits.filter({ hasText: "Hidden sibling" }).click();
  await expect(page).toHaveURL(new RegExp(doc.id + "\\?block=Discovery003"));
});

test("opening a panel as the main page preserves the previous page in the stack", async ({
  page,
}) => {
  const a = await create(page, unique(), body("Alpha"));
  const b = await create(page, unique(), body("Bravo"));
  await page.goto(
    library + "/" + a.id + "?" + new URLSearchParams({ panel: JSON.stringify([b.id]) }),
  );
  const panel = page.locator('[data-mega-docs="page-panel"]');
  await panel.getByRole("link", { name: b.title }).click();
  await expect(page.locator(editor)).toContainText("Bravo");
  await expect(panel).toContainText("Alpha");
  await page.goBack();
  await expect(page.locator(editor)).toContainText("Alpha");
  await expect(panel).toContainText("Bravo");
  await page.goForward();
  await expect(page.locator(editor)).toContainText("Bravo");
});

test("filter one of three references and restore each source's folded state", async ({ page }) => {
  const target = await create(page, unique());
  const tree = JSON.parse(outline());
  const [first, second] = tree.root.children;
  const ref = {
    type: "mega-ref",
    version: 1,
    ref: { kind: "doc", targetTitle: target.title, targetId: target.id },
  };
  first.children.splice(1, 0, ref);
  first.children[2].children.push(ref);
  second.children.push(ref);
  const source = await create(page, unique(), JSON.stringify(tree));
  await page.goto(library + "/" + target.id);
  const linked = page.locator('[data-mega-docs="linked-refs"]');
  const toggle = linked.getByRole("button", { name: source.title });
  const visible = linked.locator('[data-mega-docs="linked-ref-item"]:visible');
  await expect(visible).toHaveCount(3);
  await toggle.click();
  await expect(visible).toHaveCount(0);
  await linked.getByRole("searchbox").fill("hidden sibling");
  await expect(linked.getByRole("status")).toHaveText("1 / 3");
  await expect(visible).toHaveCount(1);
  await linked.getByRole("button", { name: "Clear filter" }).click();
  await expect(linked.getByRole("status")).toHaveText("3 / 3");
  await expect(visible).toHaveCount(0);
  await toggle.click();
  await expect(visible).toHaveCount(3);
  expect(await read(page, source.id)).toBe(source.body);
});

test("block picker shows the ancestor and offers an explicit independent creation action", async ({
  page,
}) => {
  const phrase = "needle" + crypto.randomUUID().slice(0, 8);
  const source = await create(page, unique(), outline().replace("Focused child", phrase));
  const host = await create(page, unique(), body("Host", "Discovery004"));
  await page.goto(library + "/" + host.id);
  const root = page.locator(editor);
  await root.click();
  await page.keyboard.press("End");
  await page.keyboard.type("((" + phrase);
  const menu = page.locator('[data-mega-content="block-ref-menu"]');
  const match = menu.getByRole("option").filter({ hasText: source.title });
  await expect(match).toContainText("Focused block");
  await expect(match).toHaveAttribute("aria-selected", "true");
  await menu.getByRole("button", { name: /Create a new block/ }).click();
  await expect(root.locator("[data-block-id]")).toHaveCount(2);
  await expect(root.locator("[data-block-id]").last()).toHaveText(phrase);
  await expect.poll(() => read(page, host.id)).toContain("mega-block-ref");
  const [one, two] = JSON.parse(await read(page, host.id)).root.children;
  expect(
    one.children.find((child: { type: string }) => child.type === "mega-block-ref").blockRef,
  ).toMatchObject({ targetDocId: host.id, targetBlockId: two.blockId });
  expect(JSON.stringify(one)).not.toContain("((");
  expect(await read(page, source.id)).toBe(source.body);
});

test("Chinese command search and high contrast keep long mixed content legible", async ({
  page,
}) => {
  const target = await create(page, unique());
  const data = JSON.parse(body("中文 Test ".repeat(120)));
  const first = data.root.children[0];
  first.children.push(
    { ...first.children[0], format: 3, text: "混排 BoldItalic" },
    {
      type: "mega-ref",
      version: 1,
      ref: { kind: "doc", notation: "tag", targetTitle: target.title, targetId: target.id },
    },
  );
  const doc = await create(page, unique(), JSON.stringify(data));
  await page.setViewportSize({ width: 640, height: 850 });
  await page.goto(library + "/" + doc.id);
  const root = page.locator(editor);
  const tag = root.locator('[data-ref-notation="tag"]');
  await expect(tag).toHaveCSS("color", "rgb(167, 182, 194)");
  await page.emulateMedia({ contrast: "more" });
  await expect(tag).toHaveCSS("color", "rgb(65, 90, 104)");
  await expect(root).toContainText("混排 BoldItalic");
  expect(await root.evaluate((el) => el.clientWidth)).toBeGreaterThan(180);
  expect(await root.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await expect(tag).not.toHaveCSS("color", "rgb(65, 90, 104)");
  await root.locator("[data-block-id]").first().click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await page.keyboard.insertText("公式");
  const commands = page.locator('[data-mega-content="quick-command-menu"]');
  await expect(commands.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(root).toContainText("$$");
});

test("paste a grid into a saved table, merge text, undo and preserve stable cell targets", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  const data = JSON.parse(outline());
  data.root.children[0].children[0] = {
    type: "mega-roam-macro",
    version: 1,
    text: "{{[[table]]}}",
  };
  const doc = await create(page, unique(), JSON.stringify(data));
  await page.goto(library + "/" + doc.id + "?v=1");
  const cell = (r: number, c: number) =>
    page.getByRole("textbox", { name: "Row " + r + ", column " + c });
  await expect(cell(1, 1)).toHaveValue("Focused child");
  await expect(cell(1, 1)).toHaveAttribute("readonly", "");
  await page.goto(library + "/" + doc.id);
  await expect(cell(1, 1)).toBeEditable();
  await cell(1, 1).click();
  await page.evaluate(() => navigator.clipboard.writeText("甲\t乙\nC\tD\n"));
  await page.keyboard.press("ControlOrMeta+v");
  await expect(cell(1, 2)).toHaveValue("乙");
  await expect(cell(2, 2)).toHaveValue("D");
  await cell(1, 1).click();
  await page.getByRole("button", { name: "Merge text from right" }).click();
  await expect(cell(1, 1)).toHaveValue("甲 乙");
  await expect(cell(1, 2)).toHaveValue("");
  await cell(1, 1).press("ControlOrMeta+z");
  await expect(cell(1, 2)).toHaveValue("乙");
  await expect(cell(1, 1)).toHaveValue("甲");
  await expect.poll(() => read(page, doc.id)).toContain("乙");
  const table = JSON.parse(await read(page, doc.id)).root.children[0];
  expect(table.children[1].blockId).toBe("Discovery002");
  await page.reload();
  await expect(cell(2, 2)).toHaveValue("D");
  await page.goto(library + "/" + doc.id + "?v=1");
  await expect(cell(1, 1)).toHaveValue("Focused child");
});

test("a reference and an embed count separately when one is removed", async ({ page }) => {
  const source = await create(page, unique(), outline());
  const data = JSON.parse(body("Host", "Discovery004"));
  const first = data.root.children[0];
  first.children.push({
    type: "mega-block-ref",
    version: 1,
    blockRef: {
      targetDocId: source.id,
      targetBlockId: "Discovery002",
      label: "Focused child",
      status: "ok",
    },
  });
  const embed = JSON.parse(body("", "Discovery005")).root.children[0];
  embed.children = [
    {
      type: "mega-embed",
      version: 1,
      text: "{{[[embed]]: ((Discovery002))}}",
      targetDocId: source.id,
    },
  ];
  data.root.children.push(embed);
  const host = await create(page, unique(), JSON.stringify(data));
  await page.goto(library + "/" + source.id);
  const badge = page.locator('[data-mega-docs="reference-count"][data-block-id="Discovery002"]');
  await expect(badge).toHaveText("2");
  await badge.click();
  await expect(page.locator('[data-mega-docs="block-reference-sources"]')).toContainText(
    host.title,
  );
  data.root.children.pop();
  const saved = await page.request.post("/api/mega/docs/" + host.id + "/save", {
    headers,
    data: { body: JSON.stringify(data), expectedBotWriteEpoch: 1 },
  });
  expect(saved.ok()).toBe(true);
  await page.reload();
  await expect(badge).toHaveText("1");
  await expect(badge).toHaveAttribute("aria-label", "1 reference");
});

test("copying a folded mixed-format parent includes its hidden children exactly once", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  const data = JSON.parse(outline());
  const first = data.root.children[0];
  first.collapsed = true;
  first.children[0].format = 3;
  const source = await create(page, unique(), JSON.stringify(data));
  const target = await create(page, unique(), body("Target", "Discovery004"));
  await page.goto(library + "/" + source.id);
  const root = page.locator(editor);
  const parent = root.locator('[data-block-id="Discovery001"]');
  await expect(parent.locator('[data-block-id="Discovery002"]')).toBeHidden();
  const text = parent.locator(":scope > [data-lexical-text]").first();
  await text.click();
  await text.evaluate((el) => {
    const selection = document.getSelection()!;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode()!;
    selection.setBaseAndExtent(node, 0, node, node.textContent!.length);
  });
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.toString()))
    .toBe("Focused block");
  await page.keyboard.press("ControlOrMeta+c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("Focused child");
  await page.goto(library + "/" + target.id);
  const destination = root.locator('[data-block-id="Discovery004"]');
  await expect(destination).toHaveText("Target");
  await destination.click();
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(destination).toHaveText("Target");
  await expect.poll(() => read(page, target.id)).toContain("Focused child");
  const result = JSON.parse(await read(page, target.id)).root.children;
  expect(result).toHaveLength(2);
  expect(result[1].collapsed).toBe(true);
  expect(result[1].children).toHaveLength(2);
  expect(result[1].children[0].format).toBe(3);
  expect(result[1].children[1].blockId).not.toBe("Discovery002");
  expect(JSON.stringify(result)).not.toContain("Hidden sibling");
});

test("daily navigation uses a calendar date and the finder reserves numeric issue ids", async ({
  page,
}) => {
  const day = await create(page, "2031-12-31", body("End of year"));
  await page.goto(library + "/" + day.id);
  await expect(page.locator(editor)).toContainText("End of year");
  await page.getByRole("button", { name: /Find or create/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Roam keys/ }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Alt+n");
  await expect(page.locator('[data-mega-docs="detail-title"]')).toHaveText("2032-01-01");
  await page.keyboard.press("Control+Alt+p");
  await expect(page).toHaveURL(library + "/" + day.id);
  await page.keyboard.press("Control+p");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Print" })).toBeVisible();
  await dialog.getByRole("textbox").fill("#42");
  await expect(dialog.getByRole("link")).toHaveAttribute("href", "/en/workspace/issues/42");
  await expect(dialog.getByRole("option").filter({ hasText: /Create/i })).toHaveCount(0);
  await dialog.getByRole("textbox").press("Enter");
  await expect(page).toHaveURL("/en/workspace/issues/42");
});
test("navigation during an in-flight autosave preserves the final word", async ({ page }) => {
  const doc = await create(page, unique(), body("Start"));
  await page.goto(library + "/" + doc.id);
  const input = page.locator(editor);
  await input.locator('[data-block-id="Discovery001"]').click();
  await page.keyboard.press("End");
  const sending = page.waitForRequest((request) =>
    request.method() === "POST" &&
    request.url().endsWith("/docs/" + doc.id + "/save") &&
    !!request.postData()?.includes("last word"),
  );
  await page.keyboard.type(" last word");
  await sending;
  await page.goto(library);
  await expect.poll(() => read(page, doc.id)).toContain("Start last word");
  await page.goto(library + "/" + doc.id);
  await expect(input).toContainText("Start last word");
});

test("paste a completed page reference and undo without creating a page", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const doc = await create(page, unique(), body("Before"));
  const title = unique();
  await page.goto(library + "/" + doc.id);
  const root = page.locator(editor);
  await root.locator('[data-block-id="Discovery001"]').click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  let creates = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/docs/resolve-or-create")) creates++;
  });
  await page.evaluate((name) => navigator.clipboard.writeText("[[" + name + "]]"), title);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(root.locator('[data-mega-content="ref-unresolved"]')).toHaveText(title);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(root).not.toContainText(title);
  await expect(root).toContainText("Before");
  expect(creates).toBe(0);
});
test("create a linked page in the editor and resolve it from the live title index", async ({ page }) => {
  const doc = await create(page, unique(), body("First"));
  const title = unique();
  await page.goto(library + "/" + doc.id);
  const root = page.locator(editor);
  await root.locator('[data-block-id="Discovery001"]').click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[[" + title);
  const menu = page.locator('[data-mega-content="wikilink-menu"]');
  await expect(menu.getByText('Create "' + title + '"')).toBeVisible();
  await page.keyboard.press("Enter");
  const anchor = root.locator('a[data-ref-kind="doc"]');
  await expect(anchor).toHaveText(title);
  await expect.poll(() => read(page, doc.id)).toContain(title);
  await page.reload();
  await expect(anchor).toHaveText(title);
  await anchor.click({ modifiers: ["Shift"] });
  await expect(page.locator('[data-mega-docs="page-panel"]')).toContainText(title);
  await expect(page.locator('[data-mega-docs="detail-title"]')).toHaveText(doc.title);
});

test("block history preserves descendants and records reactions and local edits only", async ({
  page,
  context,
}) => {
  const doc = await create(page, unique(), outline());
  const history = async (id: string) =>
    (await (await page.request.get("/api/mega/docs/" + doc.id + "/activity/" + id)).json()).data;
  await page.goto(library + "/" + doc.id);
  const parent = page.locator(editor + ' [data-block-id="Discovery001"] > span').first();
  const open = async () => {
    await parent.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Block history & reactions" }).click();
  };
  await parent.click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await page.keyboard.type(" draft");
  await expect.poll(() => read(page, doc.id)).toContain("Focused block draft");
  expect((await history("Discovery003")).versions).toHaveLength(1);
  expect((await history("Discovery002")).versions).toHaveLength(1);
  await open();
  const dialog = page.getByRole("dialog", { name: "Block history & reactions" });
  await expect(dialog).toContainText("Last edited by");
  await expect(dialog).not.toContainText("Unknown");
  const vote = dialog.getByRole("button", { name: /👍/ });
  await vote.click();
  await expect(vote).toHaveAttribute("aria-pressed", "true");
  const peer = await context.newPage();
  await peer.goto(library + "/" + doc.id);
  const mirror = peer.locator(editor + ' [data-block-id="Discovery001"] > span').first();
  await expect(mirror).toHaveText("Focused block draft");
  await mirror.click();
  await peer.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await peer.keyboard.type(" peer");
  await expect(parent).toHaveText("Focused block draft peer");
  await dialog.getByRole("button", { name: "Restore this block" }).last().click();
  await expect(dialog.getByRole("alert")).toContainText("has changed");
  await expect.poll(() => read(page, doc.id)).toContain("Focused block draft peer");
  await peer.close();
  await dialog.getByRole("button", { name: "Close" }).click();
  await open();
  await expect(vote).toHaveAttribute("aria-pressed", "true");
  await vote.click();
  await expect(vote).toHaveAttribute("aria-pressed", "false");
  await dialog.getByRole("button", { name: "Restore this block" }).last().click();
  await expect(parent).toHaveText("Focused block");
  await expect(page.locator(editor)).toContainText("Focused child");
  await expect.poll(() => read(page, doc.id)).not.toContain("draft");
  expect((await history("Discovery001")).versions.length).toBeGreaterThanOrEqual(4);
});

test("Desk pins, a workset and one custom hotkey survive a clean device", async ({
  page,
  context,
  browser,
}) => {
  const a = await create(page, unique(), outline());
  const b = await create(page, unique(), body("Second page"));
  await page.goto(library + "/" + a.id + "?panel=" + encodeURIComponent(JSON.stringify([b.id])));
  await expect(page.locator('[data-mega-docs="page-panel"]')).toContainText("Second page");
  await page.getByRole("button", { name: "Save workspace" }).click();
  await page.getByRole("button", { name: "Add to Desk", exact: true }).click();
  await expect(page.getByRole("button", { name: "On Desk" })).toBeVisible();
  await page
    .locator(editor + ' [data-block-id="Discovery001"] > span')
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to Desk" }).click();
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  const hotkey = page.getByRole("button", { name: "Edit hotkey · Desk" });
  await hotkey.click();
  await page.keyboard.press("Control+Shift+J");
  await expect(hotkey).toContainText("Ctrl+Shift+J");
  const other = await browser.newContext({
    storageState: { cookies: await context.cookies(), origins: [] },
    viewport: { width: 1600, height: 960 },
  });
  try {
    const device = await other.newPage();
    await device.goto(library + "/" + a.id);
    await expect(device.getByRole("button", { name: "On Desk" })).toBeVisible();
    await device.keyboard.press("Control+Shift+J");
    await expect(device).toHaveURL(/\/docs\/desk$/);
    await expect(device.getByRole("link", { name: /Focused block/ })).toBeVisible();
    await device.getByRole("link", { name: /Saved workspaces/ }).click();
    await expect(device.locator('[data-mega-docs="page-panel"]')).toContainText("Second page");
  } finally {
    await other.close();
  }
});

test("Kanban drag, Mermaid, KaTeX and structured document components", async ({ page }) => {
  const block = (value: string, id: number) =>
    JSON.parse(body(value, "Component" + id)).root.children[0];
  const data = JSON.parse(body("{{kanban}}"));
  const todo = block("Todo", 101),
    done = block("Done", 102),
    card = block("Ship docs", 103);
  card.children.push(block("Run checks", 104));
  todo.children.push(card);
  data.root.children[0].children.push(todo, done);
  const diagram = block("{{mermaid: sequenceDiagram}}", 105);
  diagram.children.push(block("A->>B: Hello", 106));
  const steps = block("{{steps: 2}}", 107);
  steps.children.push(block("First", 108), block("Second", 109));
  const timeline = block("{{timeline}}", 110);
  timeline.children.push(block("Dec 14: Review", 111));
  data.root.children.push(
    steps,
    timeline,
    diagram,
    block("$$\\int_0^1 x^2 dx$$", 112),
    block("{{callout: warning: Slow down}}", 113),
  );
  const doc = await create(page, unique(), JSON.stringify(data));
  await page.goto(library + "/" + doc.id);
  await expect(page.locator('[data-doc-widget="steps"] [aria-current=step]')).toContainText(
    "Second",
  );
  await expect(page.locator('[data-doc-widget="timeline"] time')).toHaveText("Dec 14");
  await expect(page.locator("[data-tone=warning] summary")).toContainText("Slow down");
  await expect(page.locator(".katex math")).toHaveCount(1);
  await expect
    .poll(() =>
      page
        .getByRole("img", { name: "Diagram" })
        .evaluate((el: HTMLImageElement) => el.naturalWidth),
    )
    .toBeGreaterThan(0);
  const destination = page.locator('[data-column="Component102"]');
  await page.locator('[data-card="Component103"]').dragTo(destination);
  await expect(destination).toContainText("Ship docs");
  await expect
    .poll(
      async () =>
        JSON.parse(await read(page, doc.id)).root.children[0].children[2].children[1]?.blockId,
    )
    .toBe("Component103");
  await page.reload();
  await expect(destination).toContainText("Ship docs");
  await expect(page.locator(editor)).toContainText("Run checks");
  await page.getByRole("combobox", { name: /Move card/ }).selectOption("Component101");
  await expect(page.locator('[data-column="Component101"]')).toContainText("Ship docs");
});

test("Excalidraw persists shapes and rejects a stale board save", async ({ page }) => {
  const doc = await create(page, unique(), body("{{whiteboard}}"));
  const api = "/api/mega/docs/" + doc.id + "/board/Discovery001";
  await page.goto(library + "/" + doc.id);
  await page.getByRole("button", { name: "Open board" }).click();
  const dialog = page.getByRole("dialog", { name: "Whiteboard" });
  const save = dialog.getByRole("button", { name: "Save drawing" });
  await expect(save).toBeEnabled();
  const canvas = dialog.locator("canvas.excalidraw__canvas.interactive");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 400, box.y + 250);
  await dialog.getByTitle(/Rectangle —/).click();
  await expect(dialog.getByRole("radio", { name: "Rectangle" })).toBeChecked();
  await page.mouse.move(box.x + 400, box.y + 250);
  await page.mouse.down();
  await page.mouse.move(box.x + 590, box.y + 385, { steps: 8 });
  await page.mouse.up();
  await save.click();
  await expect(dialog.getByText("Saved", { exact: true })).toBeVisible();
  const state = async () => (await (await page.request.get(api)).json()).data;
  const drawing = await state();
  expect(drawing.scene[0].type).toBe("rectangle");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Open board" }).click();
  await expect(save).toBeEnabled();
  await expect(canvas).toBeVisible();
  await save.click();
  await expect.poll(async () => (await state()).revision).toBe(2);
  expect((await state()).scene[0].id).toBe(drawing.scene[0].id);
  expect(
    (await page.request.post(api, { headers, data: { revision: 1, scene: [] } })).status(),
  ).toBe(409);
});

test("daily calendar browses without writes, copies a template once and edits consecutive notes", async ({
  page,
}) => {
  const title = unique();
  const template = await create(page, title, outline().replace("Focused block", "Standup #mega2/templates"));
  const previous = await create(page, "2096-02-28", body("Review changes").replace('"variant":"text"', '"variant":"todo"'));
  const writes: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/docs/resolve-or-create")) writes.push(request.postDataJSON().title);
  });
  await page.goto(library);
  await page.locator('[data-nav="calendar"]').click();
  await expect(page.getByRole("heading", { name: "Daily notes" })).toBeVisible();
  await page.goto(library + "/calendar?date=2096-02-28");
  const grid = page.locator('[data-mega-docs="calendar"]');
  const prev = grid.locator('[data-date="2096-02-28"]');
  await expect(prev).toContainText("Review changes");
  await expect(grid.locator('[data-day="2096-02-28"]')).toHaveAccessibleName(/Open tasks 1/);
  await expect(grid.locator("aside a").filter({ hasText: "Review changes" })).toHaveAttribute("href", /block=Discovery001/);
  await grid.getByRole("button", {name:"Next month"}).click();
  await expect(grid.getByRole("heading", {name:"March 2096"})).toBeVisible();
  await grid.getByRole("button", {name:"Previous month"}).click();
  expect(writes).toEqual([]);
  const select = grid.getByRole("combobox", {name:"Daily note template"});
  await select.selectOption({label:"Standup · " + title});
  await expect(select.locator("option:checked")).toHaveText("Standup · " + title);
  await grid.locator('[data-day="2096-02-29"]').click();
  const note = grid.locator('[data-date="2096-02-29"]');
  const field = note.locator("[contenteditable=true]");
  await expect(field).toContainText("Focused child");
  await expect(prev).toContainText("Review changes");
  const id = (await note.getByRole("link", {name:"2096-02-29"}).getAttribute("href"))!.split("/").pop()!;
  expect(await read(page,id)).not.toContain("Discovery002");
  await field.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" done");
  await expect.poll(() => read(page,id)).toContain(" done");
  await grid.getByRole("button", {name:"Previous day"}).click();
  await grid.getByRole("button", {name:"Next day"}).click();
  await expect(field).toContainText(" done");
  expect(writes).toEqual(["2096-02-29"]);
  expect(await read(page,template.id)).toEqual(template.body);
  expect(await read(page,previous.id)).toContain("Review changes");
  await select.selectOption("");
  await expect(select).toHaveValue("");
});

test("Imagine opens an editable map and saves the generated board to its source", async ({page})=>{
 const doc=await create(page,unique(),outline());
 await page.goto(library+"/imagine?doc="+doc.id+"&block=Discovery001");
 await expect(page.getByRole("article")).toContainText("Focused child");
 await expect(page.getByRole("article")).not.toContainText("Hidden sibling");
 await page.getByRole("button",{name:"Open whiteboard"}).click();
 const dialog=page.getByRole("dialog",{name:"Whiteboard"});
 await expect(dialog.locator("canvas").first()).toBeVisible({timeout:15000});
 await dialog.getByRole("button",{name:"Save drawing"}).click();
 await expect(dialog.getByText("Saved",{exact:true})).toBeVisible();
 const board=(await (await page.request.get("/api/mega/docs/"+doc.id+"/board/Discovery001")).json()).data;
 expect(board.scene.filter((item:{type:string})=>item.type==="text")).toHaveLength(2);
 await page.goto(library+"/imagine?doc="+doc.id);
 await page.getByRole("button",{name:"Open whiteboard"}).click();
 await expect(dialog.locator("canvas").first()).toBeVisible({timeout:15000});
 await dialog.getByRole("button",{name:"Save drawing"}).click();
 await expect(dialog.getByText("Saved",{exact:true})).toBeVisible();
 const entire=(await (await page.request.get("/api/mega/docs/"+doc.id+"/board/document")).json()).data;
 expect(entire.scene.filter((item:{type:string})=>item.type==="text").length).toBeGreaterThan(2);
 expect(await read(page,doc.id)).toEqual(doc.body);
});

test("review cards respect extension settings and remember answers",async({page})=>{
 const doc=await create(page,unique(),outline().replace("Focused block","What changed? #card"));
 await page.goto(library+"/extensions");
 await expect(page.getByRole("article")).toContainText("What changed?");
 await page.getByRole("button",{name:"Show answer"}).click();
 await expect(page.getByRole("article")).toContainText("Focused child");
 await page.getByRole("button",{name:"Remembered"}).click();
 await expect(page.getByText("No cards due.")).toBeVisible();
 await page.getByRole("checkbox",{name:"Cards",exact:true}).uncheck();
 await expect(page.getByRole("heading",{name:"Spaced repetition"})).toBeHidden();
 await page.reload();
 await expect(page.getByRole("checkbox",{name:"Cards",exact:true})).not.toBeChecked();
 expect(await read(page,doc.id)).toEqual(doc.body);
});

test("document trash restores the body and supports confirmed permanent deletion",async({page})=>{
 const doc=await create(page,unique(),body("Preserve me"));
 const remove=async()=>expect((await page.request.post("/api/mega/docs/"+doc.id+"/delete",{headers,data:{}})).ok()).toBeTruthy();
 await remove();
 await page.goto(library+"/trash");
 await expect(page.getByRole("textbox")).toHaveValue(doc.title);
 await page.getByRole("button",{name:"Restore",exact:true}).click();
 await expect(page.getByText("Trash is empty.")).toBeVisible();
 expect(await read(page,doc.id)).toContain("Preserve me");
 await remove();
 await page.reload();
 page.once("dialog",dialog=>dialog.accept());
 await page.getByRole("button",{name:"Delete forever"}).click();
 await expect(page.getByText("Trash is empty.")).toBeVisible();
});

test("Shared with Me is limited to other authors who explicitly added the user", async ({page,browser})=>{
  const shared=await create(page,unique(),body("shared"));
  const unrelated=await create(page,unique(),body("ordinary"));
  const other=await browser.newContext({baseURL:origin});
  try{
    await other.addCookies(mintSessionCookies().cookies);
    const recipient=await other.newPage();
    const users=(await (await recipient.request.get("/api/mega/users")).json()).data as {id:string;isSelf:boolean}[];
    const person=users.find(u=>u.isSelf)!;
    await page.goto(library+"/"+shared.id);
    await page.locator('[data-mega-docs="share"]').click();
    const dialog=page.locator('[data-mega-docs="share-dialog"]');
    await dialog.getByRole("combobox").selectOption(person.id);
    const saved=page.waitForResponse(r=>r.url().endsWith("/"+shared.id+"/share"));
    await dialog.locator("form button").click();
    expect((await saved).ok()).toBeTruthy();
    await recipient.goto(library);
    await recipient.locator('[data-nav="shared"]').click();
    await expect(recipient).toHaveURL(/filter=shared/);
    await expect(recipient.getByText(shared.title,{exact:true}).first()).toBeVisible();
    await expect(recipient.getByText(unrelated.title,{exact:true})).toHaveCount(0);
  }finally{await other.close();}
});

test("graph canvas fills the workspace by default",async({page})=>{
  await create(page,unique(),body("graph"));
  await page.goto(library+"/graph");
  const root=page.locator('[data-mega-shell="workspace-content"]');
  const canvas=page.locator('[data-mega-docs="graph-flow"]');
  await expect(canvas).toBeVisible();
  for(const width of [1560,900]){
    await page.setViewportSize({width,height:840});
    const frame=await root.boundingBox();
    const area=await canvas.boundingBox();
    expect(Math.abs(area!.width-frame!.width)).toBeLessThan(4);
    expect(Math.abs(area!.height-frame!.height)).toBeLessThan(4);
  }
});

test("outline selects text, formats selection, moves a block and inserts a divider",async({page})=>{
 const doc=await create(page,unique(),outline());
 await page.goto(library+"/"+doc.id);
 const root=page.locator(editor);
 const target=root.locator('[data-block-id="Discovery003"]');
 await expect(target).toHaveText("Hidden sibling");
 await target.locator('[data-lexical-text="true"]').dblclick({position:{x:12,y:8}});
 const tools=page.locator('[data-mega-content="formatting"]');
 await expect(tools).toBeVisible();
 await tools.getByRole("button",{name:"Bold",exact:true}).click();
 await expect(target.locator("strong")).toHaveCount(1);
 await page.keyboard.press("ArrowRight");
 await target.click();
 await page.keyboard.press("Alt+ArrowUp");
 await expect(root.locator("[data-block-id]").first()).toHaveAttribute("data-block-id","Discovery003");
 await page.keyboard.press(process.platform==="darwin"?"Meta+ArrowRight":"End");
 await page.keyboard.press("Enter");
 await page.keyboard.type("---");
 await page.keyboard.press("Enter");
 await expect(root.locator("hr")).toHaveCount(1);
});

test("outline keys collapse a parent and cycle TODO without splitting the block", async ({page})=>{
  const doc=await create(page,unique(),outline());
  await page.goto(library+"/"+doc.id);
  const root=page.locator(editor);
  const parent=root.locator('[data-block-id="Discovery001"]');
  await parent.locator('[data-lexical-text]').first().click();
  await page.keyboard.press("Control+ArrowUp");
  await expect(parent).toHaveAttribute("data-collapsed","true");
  await page.keyboard.press("Control+ArrowDown");
  await expect(parent).not.toHaveAttribute("data-collapsed","true");
  await page.keyboard.press("Control+Enter");
  await expect(parent).toHaveAttribute("data-todo-checked","false");
  await page.keyboard.press("Control+Enter");
  await expect(parent).toHaveAttribute("data-todo-checked","true");
  await page.keyboard.press("Control+Enter");
  await expect(parent).not.toHaveAttribute("data-todo-checked",/true|false/);
  await expect(parent).toContainText("Focused child");
});

test("drag a subtree, indent selected siblings, then delete only those siblings", async ({page})=>{
  const original = JSON.parse(outline());
  original.root.children.push(JSON.parse(body("Last", "Discovery004")).root.children[0]);
  const doc = await create(page, unique(), JSON.stringify(original));
  await page.goto(library+"/"+doc.id);
  const root=page.locator(editor);
  const rows=root.locator(":scope > [data-block-id]");
  await expect(rows).toHaveCount(3);
  const source=await rows.first().boundingBox();
  const dest=await rows.last().boundingBox();
  await page.mouse.move(source!.x+10, source!.y+10);
  await page.mouse.down();
  await page.mouse.move(dest!.x+40, dest!.y+18, {steps:10});
  await page.mouse.up();
  await expect(rows.last()).toHaveAttribute("data-block-id","Discovery001");
  await expect(rows.last()).toContainText("Focused child");
  async function selectPair() {
    await root.evaluate((element)=>{
      const text=(id:string)=>element.querySelector('[data-block-id="'+id+'"] > [data-lexical-text]')!.firstChild!;
      const last=text("Discovery002");
      document.getSelection()!.setBaseAndExtent(text("Discovery004"),0,last,last.textContent!.length);
    });
    await expect(page.locator('[data-mega-content="formatting"]')).toBeVisible();
  }
  await selectPair();
  await page.keyboard.press("Tab");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Focused child");
  await selectPair();
  await page.keyboard.press("Shift+Tab");
  await expect(rows).toHaveCount(3);
  await selectPair();
  await page.keyboard.press("Backspace");
  await expect(root).not.toContainText("Focused child");
  await expect(root).not.toContainText("Last");
  await expect(root).toContainText("Hidden sibling");
});

test("paste an uploaded image after a code block without editing its source",async({page})=>{
  const original=JSON.parse(body("const answer = 42"));
  const first=original.root.children[0];
  first.type="mega-code-block";
  first.language="js";
  delete first.variant;
  const doc=await create(page,unique(),JSON.stringify(original));
  await page.route("**/api/upload?purpose=attachment",route=>route.fulfill({json:{data:{url:origin+"/attachments/pasted.png"}}}));
  await page.goto(library+"/"+doc.id);
  const root=page.locator(editor);
  const code=root.locator('code[data-mega-leaf-block="code"]');
  await code.click();
  await code.evaluate(element=>{
    const clipboardData=new DataTransfer();
    clipboardData.items.add(new File(["sample"],"pasted.png",{type:"image/png"}));
    element.dispatchEvent(new ClipboardEvent("paste",{clipboardData,bubbles:true,cancelable:true}));
  });
  await expect(root.getByRole("img",{name:"pasted.png"})).toHaveAttribute("src",/pasted\.png/);
  await expect.poll(()=>read(page,doc.id)).toContain("pasted.png");
  const [savedCode,image]=JSON.parse(await read(page,doc.id)).root.children;
  expect(savedCode).toMatchObject({type:"mega-code-block",blockId:"Discovery001"});
  expect(savedCode.children.map((part:{text:string})=>part.text).join("")).toBe("const answer = 42");
  expect(JSON.stringify(image)).toContain("pasted.png");
});
