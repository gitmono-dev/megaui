import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

type Snapshot = { session_key: string; checkpoint_key: string; bytes: number; digest: string };
type Oracle = { stream_id: string; tip: string; snapshots: Snapshot[] };

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error("Missing isolated fixture setting " + name);
  return value;
}
async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest("hex");
}
async function command(dir: string, action: string) {
  const marker = join(dir, action);
  await rm(marker + ".done", { force: true });
  await writeFile(marker, "", { flag: "wx" });
  await expect.poll(() => existsSync(marker + ".done"), { timeout: 60000 }).toBe(true);
}
async function switchAccount(page: Page, actor: "A" | "B") {
  const raw = (await readFile(join(required("TRACES_ACCOUNTS"), actor), "utf8")).trim();
  const pos = raw.indexOf("=");
  if (pos < 1 || /[;\s]/.test(raw)) throw new Error("Invalid isolated session");
  await page.context().clearCookies();
  await page.context().addCookies([
    {
      name: raw.slice(0, pos),
      value: raw.slice(pos + 1),
      url: required("TRACES_UI_URL"),
      httpOnly: true,
    },
  ]);
}

async function compare(page: Page, snapshot: Snapshot, large: boolean) {
  const panel = page.locator('[data-traces="checkpoints"]');
  const item = panel.getByText(snapshot.checkpoint_key, { exact: true });
  while (!(await item.count()) && (await panel.getByText(/^(Next page|下一页)$/).count())) {
    await panel.getByText(/^(Next page|下一页)$/).click();
    await expect(panel.locator("h1")).toBeVisible();
  }
  await item.click();
  await expect(panel.locator("pre")).toHaveCount(0);
  if (large && snapshot.bytes > 16384) await panel.getByRole("combobox").selectOption("131072");
  await panel.getByText(/^(Read transcript|阅读正文)$/).click();
  const hash = createHash("sha256");
  if (!snapshot.bytes) await expect(panel.getByText(/^(Empty transcript|空正文)$/)).toBeVisible();
  for (let start = 0; start < snapshot.bytes;) {
    // Watch the actual reading window. Only one page crosses the protocol at a time.
    const chunk = await panel.evaluate(
      (root, offset) =>
        new Promise<{ text: string; end: number }>((resolve, reject) => {
          const stop = () => {
            observer.disconnect();
            clearTimeout(timer);
          };
          function check() {
            if (root.querySelector("[role=alert]")) {
              stop();
              reject(new Error("Reading rejected at offset " + offset));
              return;
            }
            const span = root.querySelector('pre span[data-start="' + offset + '"]');
            if (!span) return;
            stop();
            const text = span.textContent ?? "";
            const end = Number(span.getAttribute("data-end"));
            if (!text || end !== offset + new TextEncoder().encode(text).length) {
              reject(new Error("Invalid UTF-8 range"));
              return;
            }
            const more = Array.from(root.querySelectorAll("article button")).find((button) =>
              /^(Continue reading|继续阅读)$/.test(button.textContent ?? ""),
            );
            if (more instanceof HTMLButtonElement) more.click();
            resolve({ text, end });
          }
          const observer = new MutationObserver(check);
          const timer = setTimeout(() => {
            stop();
            reject(new Error("Page timeout at offset " + offset));
          }, 20000);
          observer.observe(root, { childList: true, subtree: true, characterData: true });
          check();
        }),
      start,
    );
    hash.update(chunk.text);
    start += Buffer.byteLength(chunk.text);
    expect(chunk.end).toEqual(start);
    expect(start).toBeLessThanOrEqual(snapshot.bytes);
  }
  expect(hash.digest("hex")).toEqual(snapshot.digest);
  await expect(panel.getByText(/^(Continue reading|继续阅读)$/)).toHaveCount(0);
}

test("isolated Libra push, independent fetch and authenticated browser recovery", { tag: "@traces-isolated" }, async ({
  page,
  baseURL,
}, info) => {
  test.setTimeout(7200000);
  expect(info.config.workers).toEqual(1);
  expect(info.project.retries).toEqual(0);
  expect(required("E2E_SKIP_WEBSERVER")).toBe("1");
  expect(required("E2E_BASE_URL")).toEqual(required("TRACES_UI_URL"));
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(await page.context().cookies()).toHaveLength(0);
  page.setDefaultTimeout(30000);
  const dir = required("TRACES_HANDOFF");
  const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf8"));
  expect(meta.storage).toBe(required("TRACES_STORAGE"));
  expect(["active", "legacy"]).toContain(meta.storage);
  expect(meta.hash).toBe(required("TRACES_HASH"));
  expect(["sha1", "sha256"]).toContain(meta.hash);
  expect(meta.sha).toEqual(required("TRACES_MEGA_SHA"));
  expect(meta.binary_sha256).toEqual(required("TRACES_MEGA_DIGEST"));
  expect(await digest(meta.binary)).toEqual(meta.binary_sha256);
  expect(meta.project_path).toEqual("/project");
  const ui = JSON.parse(await readFile(required("TRACES_UI_BUILD"), "utf8"));
  expect(ui.sha).toEqual(required("TRACES_UI_SHA"));
  expect(ui.origin).toEqual(baseURL);
  expect(await digest(ui.binary)).toEqual(required("TRACES_UI_DIGEST"));
  expect(ui.binary_sha256).toEqual(required("TRACES_UI_DIGEST"));
  expect(ui.build_id).toMatch(/^[a-zA-Z0-9_-]+$/);
  const asset = await page.request.get("/_next/static/" + ui.build_id + "/_buildManifest.js");
  expect(asset.status()).toBe(200);
  expect(
    createHash("sha256")
      .update(await asset.body())
      .digest("hex"),
  ).toBe(await digest(resolve(ui.binary, "../.next/static", ui.build_id, "_buildManifest.js")));
  await switchAccount(page, "A");
  async function query(path: string) {
    const response = await page.request.get("/api/mega/traces/" + path);
    expect(response.status()).toBe(200);
    return (await response.json()).data;
  }
  expect(await digest(required("TRACES_LIBRA_DRIVER"))).toEqual(required("TRACES_LIBRA_DIGEST"));
  const caps = await query("capabilities");
  expect(caps.snapshot_read_version).toBe(2);
  expect(caps.server_id).toBe(meta.server_id);
  const target = await query("targets/resolve?path=%2Fproject");
  expect(target.target_id).toBe(meta.target_id);
  const port = Number(required("TRACES_MEGA_PORT"));
  expect([34672, 34681, 34682, 34683, 34684]).toContain(port);
  expect(meta.port).toBe(port);
  async function verifyArchive(mode: "LTS_HOOK_DIR" | "LTS_BROWSER_DIR") {
    const fixture = await mkdtemp(join(tmpdir(), "traces-oracle-"));
    let oracle: Oracle;
    const directory = async () =>
      (await query("targets/" + meta.target_id + "/streams")).items.find(
        (s: { stream_id: string }) => s.stream_id === oracle.stream_id,
      );
    try {
      // The worker locks the stream while projecting a checkpoint. Pause only
      // the single-push hook, or the second F push waits behind that same lock.
      if (mode === "LTS_HOOK_DIR") await command(dir, "index-pause");
      try {
        const result = spawnSync(
          required("TRACES_LIBRA_DRIVER"),
          ["snapshot_roundtrip", "--nocapture"],
          {
            cwd: resolve("../libra"),
            env: {
              ...process.env,
              RUST_MIN_STACK: "33554432",
              [mode]: fixture,
              LTS_HOOK_MULTIPART: mode === "LTS_HOOK_DIR" ? "1" : undefined,
              LTS_MEGA2_URL: "http://127.0.0.1:" + port + "/project.git",
              LTS_MEGA2_TOKEN_FILE: join(dir, "token"),
              LTS_HASH_KIND: meta.hash,
              LTS_ROUNDS: "4",
            },
            stdio: "ignore",
            timeout: 900000,
          },
        );
        expect(result.status, "isolated push and independent Git recovery").toEqual(0);
        oracle = JSON.parse(await readFile(join(fixture, "oracle.json"), "utf8"));
        expect(oracle.snapshots.length).toBeGreaterThan(0);
        if (mode === "LTS_BROWSER_DIR") {
          expect(oracle.snapshots.some((s) => s.bytes === 0)).toBe(true);
          expect(oracle.snapshots.some((s) => s.bytes > 262144)).toBe(true);
        } else {
          // The real hook driver also checks 193 lines, redaction and at least four parts.
          expect(oracle.snapshots.some((s) => s.bytes > 3 * 262144)).toBe(true);
        }
        const stream = await directory();
        expect(stream.accepted_tip).toBe(oracle.tip);
        if (mode === "LTS_HOOK_DIR") {
          expect(stream.indexed_tip).not.toBe(oracle.tip);
          await page.goto("/en/workspace/traces");
          const panel = page.locator('[data-traces="streams"]');
          await panel.getByRole("textbox").fill(meta.project_path);
          await panel.getByText("Browse streams").click();
          await expect(panel.getByRole("link").filter({ hasText: oracle.stream_id })).toContainText(
            "Indexing",
          );
        }
      } finally {
        if (mode === "LTS_HOOK_DIR") await command(dir, "index-resume");
      }
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
    await expect
      .poll(async () => (await directory())?.indexed_tip, { intervals: [2000], timeout: 120000 })
      .toBe(oracle.tip);
    return browse(oracle, mode);
  }
  async function browse(oracle: Oracle, mode: string) {
    const large = mode === "history" || mode === "legacy";
    const sessions = [...new Set(oracle.snapshots.map((s) => s.session_key))];
    if (mode === "LTS_BROWSER_DIR") expect(sessions.length).toBeGreaterThanOrEqual(2);
    for (const lang of ["en", "zh-CN"]) {
      for (const viewport of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
      ]) {
        if (large && (lang !== "en" || viewport.width !== 1440)) continue;
        await page.setViewportSize(viewport);
        const root = "/" + lang + "/workspace/traces";
        await page.goto(root);
        const panel = page.locator('[data-traces="streams"]');
        await panel.getByRole("textbox").fill(meta.project_path);
        await panel.getByText(/^(Browse streams|浏览数据流)$/).click();
        await panel.getByRole("link").filter({ hasText: oracle.stream_id }).click();
        for (const key of sessions) {
          await page.locator('[data-traces="sessions"]').getByText(key, { exact: true }).click();
          await expect(page.locator('[data-traces="checkpoints"] h1')).toHaveText(key);
          const snapshots = oracle.snapshots
            .filter((s) => s.session_key === key)
            .sort((a, b) => (a.checkpoint_key < b.checkpoint_key ? -1 : 1));
          // Keep one serial cursor per tab. Only the long S1 history uses extra tabs.
          const tabs = [page];
          let verified = 0;
          try {
            if (mode === "history" && snapshots.length === 100) {
              for (let i = 0; i < 2; i++) {
                const tab = await page.context().newPage();
                tabs.push(tab);
                tab.setDefaultTimeout(30000);
                await tab.setViewportSize(viewport);
                await tab.goto(page.url());
                await expect(tab.locator('[data-traces="checkpoints"] h1')).toHaveText(key);
              }
            }
            await Promise.all(
              tabs.map(async (tab, offset) => {
                for (let i = offset; i < snapshots.length; i += tabs.length) {
                  await compare(tab, snapshots[i]!, large);
                  verified++;
                  if (large && verified % 10 === 0) console.info("Verified checkpoints", verified);
                }
              }),
            );
            expect(verified).toBe(snapshots.length);
          } finally {
            await Promise.all(tabs.slice(1).map((tab) => tab.close()));
          }
          await page.locator('[data-traces="checkpoints"] a').first().click();
          await expect(page.locator("article pre")).toHaveCount(0);
        }
      }
    }
    return { oracle, sessions };
  }
  async function checkExisting(name: string, mode: string) {
    const archive: Oracle = JSON.parse(await readFile(required(name), "utf8"));
    const streams = await query("targets/" + meta.target_id + "/streams");
    const stream = streams.items.find(
      (s: { stream_id: string }) => s.stream_id === archive.stream_id,
    );
    expect(stream.accepted_tip).toBe(archive.tip);
    expect(stream.indexed_tip).toBe(archive.tip);
    if (mode === "history") {
      expect(archive.snapshots.length).toBeGreaterThanOrEqual(102);
      const main = archive.snapshots.filter((s) => s.session_key === "lts-session");
      expect(main.length).toBe(100);
      expect(main.reduce((sum, s) => sum + s.bytes, 0)).toBe(517120000);
    } else expect(archive.snapshots.some((s) => s.bytes > 50 * 1024 * 1024)).toBe(true);
    await browse(archive, mode);
  }
  if (process.env.TRACES_REHEARSAL !== "1") {
    await checkExisting("TRACES_HISTORY_ORACLE", "history");
    await checkExisting("TRACES_MULTIPART_ORACLE", "legacy");
  } else {
    info.annotations.push({ type: "rehearsal", description: "No release acceptance" });
  }
  const hook = await verifyArchive("LTS_HOOK_DIR");
  const { oracle, sessions } = await verifyArchive("LTS_BROWSER_DIR");
  expect(hook.oracle.stream_id).not.toEqual(oracle.stream_id);
  const root = "/en/workspace/traces";
  const path = root + "/streams/" + oracle.stream_id;
  await page.goto(path);
  await page.locator('[data-traces="sessions"]').getByText(sessions[0]!, { exact: true }).click();
  const panel = page.locator('[data-traces="checkpoints"]');
  await expect(panel.locator("h1")).toHaveText(sessions[0]!);
  const detail = page.url();
  await panel.getByText(oracle.snapshots[0]!.checkpoint_key, { exact: true }).click();
  await panel.getByText("Read transcript").click();
  await expect(panel.locator("pre")).toBeVisible();
  // The service owner finishes both replica checks before we change permissions.
  if (process.env.TRACES_REHEARSAL !== "1") {
    await expect
      .poll(() => existsSync(join(dir, "ui-ready")), { timeout: 1800000, intervals: [2000] })
      .toBe(true);
  }
  await command(dir, "revoke");
  try {
    await panel.getByText("Continue reading").click();
    await expect(panel.locator("pre")).toHaveCount(0);
    await expect(panel.getByRole("alert")).toBeVisible();
    await page.reload();
    await expect(panel.getByRole("alert")).toBeVisible();
  } finally {
    await command(dir, "restore");
  }
  await panel.getByText("Retry").click();
  await expect(panel.locator("h1")).toBeVisible();
  await command(dir, "pause");
  try {
    await page.reload();
    await expect(panel.getByRole("alert")).toContainText("unavailable", { timeout: 15000 });
  } finally {
    await command(dir, "resume");
  }
  await panel.getByText("Retry").click();
  await expect(panel.locator("h1")).toBeVisible();
  await page.goto("/en/workspace/sessions/sess_demo");
  await expect(page.locator('[data-mega-session="not-found"]')).toBeVisible();
  await expect(page.locator('[data-mega-session="usage"]')).toHaveCount(0);
  await page.goto(detail);
  await panel.getByText(oracle.snapshots[0]!.checkpoint_key, { exact: true }).click();
  await panel.getByText("Read transcript").click();
  await expect(panel.locator("pre")).toBeVisible();
  expect(
    await page.evaluate(
      async () =>
        (
          await fetch("/api/auth/sign-out", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          })
        ).ok,
    ),
  ).toBe(true);
  await page.reload();
  // The page stays open to a guest; Mega2's `public_read` decides what it shows.
  await expect(page.locator('[data-mega-shell="rail-signin"]')).toBeVisible();
  await expect(page).toHaveURL(detail);
  await expect(panel.locator("pre")).toHaveCount(0);
  await switchAccount(page, "B");
  await page.goto(detail);
  await expect(panel.getByRole("alert")).toContainText("resource is unavailable");
  await expect(panel.locator("pre")).toHaveCount(0);
});
