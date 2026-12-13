import { execFileSync } from "node:child_process";
import { test, expect, type Page } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";
import {
  lexicalDocumentWithText,
  lexicalDocumentWithBlockTree,
} from "./helpers/workspace-docs-roam-fixture";

const headers = { Origin: new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:3000").origin };
const docs = "/en/workspace/docs/";
const editor = '[data-mega-docs="article"] [contenteditable=true]';
const create = async (page: Page, title: string, body: string) => {
  const response = await page.request.post("/api/mega/docs", { headers, data: { title, body } });
  expect(response.ok()).toBe(true);
  return (await response.json()).data as { id: string; title: string; body: string };
};
const read = async (page: Page, id: string) =>
  (await (await page.request.get("/api/mega/docs/" + id)).json()).data;
const single = (value: string) =>
  lexicalDocumentWithText(value).replace("roam-text-block", "Session00001");
const unique = () => "Session " + crypto.randomUUID();
test.beforeEach(async ({ context }) => {
  await context.addCookies(mintSessionCookies().cookies);
});

test("two clients converge after a move, a rename, an offline edit and a snapshot restore", async ({
  page,
  browser,
}) => {
  const tree = lexicalDocumentWithBlockTree()
    .replace("roam-focus-block", "Session00001")
    .replace("roam-focused-child", "Session00002")
    .replace("roam-hidden-sibling", "Session00003");
  const doc = await create(page, unique(), tree);
  const second = await browser.newContext();
  try {
    await second.addCookies(mintSessionCookies().cookies);
    const peer = await second.newPage();
    await page.goto(docs + doc.id);
    const first = page.locator(editor);
    const mirror = peer.locator(editor);
    await expect(first).toContainText("Focused child");
    await peer.goto(docs + doc.id);
    await expect(mirror).toContainText("Focused child");
    const name = unique();
    await peer.locator('[data-mega-docs="rename-entry"]').click();
    await peer.locator('[data-mega-docs="rename-input"]').fill(name);
    await first.locator('[data-block-id="Session00001"] > span').first().click();
    await Promise.all([
      peer.locator('[data-mega-docs="rename-input"]').press("Enter"),
      page.keyboard.press("Alt+ArrowDown"),
    ]);
    await expect(mirror.locator(":scope > [data-block-id]").first()).toHaveAttribute(
      "data-block-id",
      "Session00003",
    );
    await expect.poll(async () => (await read(page, doc.id)).title).toBe(name);
    await second.setOffline(true);
    await mirror.locator('[data-block-id="Session00002"]').click();
    await peer.keyboard.press("End");
    await peer.keyboard.type(" offline");
    await expect(mirror).toContainText("Focused child offline");
    await second.setOffline(false);
    await expect(first).toContainText("Focused child offline", { timeout: 20000 });
    await expect
      .poll(async () => (await read(page, doc.id)).body, { timeout: 20000 })
      .toContain("Focused child offline");
    const latest = await read(page, doc.id);
    await page.goto(docs + doc.id + "?v=1");
    await expect(page.locator(editor)).toHaveCount(0);
    await page.locator('[data-mega-docs="restore"]').click();
    await expect(first).toContainText("Focused child");
    await expect(first).not.toContainText("offline");
    await expect
      .poll(async () => (await read(page, doc.id)).botWriteEpoch)
      .toBeGreaterThan(latest.botWriteEpoch);
    await peer.bringToFront();
    await expect(mirror).not.toContainText("offline", { timeout: 15000 });
    await expect(mirror).toContainText("Focused child");
    const restored = await read(page, doc.id);
    expect(restored.body).not.toContain("offline");
    expect(restored.title).toBe(name);
  } finally {
    await second.close();
  }
});

test("a viewer cannot link or edit a preview, then loses titles, results, embeds and panel access", async ({
  page,
  browser,
}) => {
  const target = await create(page, unique(), single("private " + unique()));
  const hostBody = JSON.parse(single("open: "));
  hostBody.root.children[0].children.push({
    type: "mega-ref",
    version: 1,
    ref: { kind: "doc", targetId: target.id, targetTitle: target.title },
  });
  const embed = JSON.parse(single("")).root.children[0];
  embed.blockId = "Session00002";
  embed.children = [
    {
      type: "mega-embed",
      version: 1,
      text: "{{[[embed]]: ((Session00001))}}",
      targetDocId: target.id,
    },
  ];
  hostBody.root.children.push(embed);
  const host = await create(page, unique(), JSON.stringify(hostBody));
  const guest = await browser.newContext({ viewport: { width: 1650, height: 980 } });
  try {
    await guest.addCookies(mintSessionCookies().cookies);
    const viewer = await guest.newPage();
    const actor = (await (await viewer.request.get("/api/auth/get-session")).json()).user.id;
    function change(role: string) {
      execFileSync(
        "psql",
        [
          process.env.DATABASE_URL!,
          "-v",
          "ON_ERROR_STOP=1",
          "-v",
          "id=" + target.id,
          "-v",
          "actor=" + actor,
          "-v",
          "role=" + role,
        ],
        {
          input:
            "INSERT INTO mega_doc_collaborators(id,doc_id,user_id,role) VALUES ('" +
            crypto.randomUUID() +
            "',:'id',:'actor',:'role') ON CONFLICT(doc_id,user_id) DO UPDATE SET role=excluded.role;",
          stdio: "pipe",
        },
      );
    }
    change("viewer");
    await viewer.goto(
      docs + host.id + "?" + new URLSearchParams({ panel: JSON.stringify([target.id]) }),
    );
    const panel = viewer.locator('[data-mega-docs="page-panel"]');
    const preview = viewer.locator('[data-mega-content="embed-block"]').first();
    await expect(preview).toContainText("private");
    await expect(preview.getByRole("button", { name: "Edit source here" })).toHaveCount(0);
    await expect(panel).toContainText(target.title);
    await expect(panel.locator("[contenteditable=true]")).toHaveCount(0);
    const forbidden = await viewer.request.post("/api/mega/docs/" + target.id + "/save", {
      headers,
      data: { body: single("denied"), expectedBotWriteEpoch: 1 },
    });
    expect(forbidden.status()).toBe(403);
    change("denied");
    await page.bringToFront();
    await viewer.bringToFront();
    await expect(panel).not.toContainText(target.title);
    await expect(preview).not.toContainText("private");
    await expect(viewer.locator(editor)).not.toContainText(target.title);
    await viewer.getByRole("button", { name: /Find or create/ }).click();
    const dialog = viewer.getByRole("dialog");
    await dialog.getByRole("textbox").fill(target.title);
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await expect(dialog.getByRole("option")).toContainText(/Create/i);
    expect((await read(page, target.id)).body).toBe(target.body);
  } finally {
    await guest.close();
  }
});
