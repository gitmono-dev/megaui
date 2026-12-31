import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test("validates UTF-8 offsets, clears stale or revoked content and renders empty snapshots", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  const completeness = { status: "complete", redacted: true };
  const first = "中<img>\r\n";
  const size = new TextEncoder().encode(first).length;
  const items = ["a", "b", "empty"].map((id) => ({
    session_id: "s",
    checkpoint_id: id,
    checkpoint_key: id,
    resource_count: 1,
    byte_start: 0,
    byte_end: id === "empty" ? 0 : size + 2,
    completeness,
  }));
  let mode = "late";
  let unblock!: () => void;
  const wait = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  let pending = false;
  await page.route("**/api/mega/traces/**", async (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    const path = url.pathname;
    if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
    if (path.endsWith("/sessions/s"))
      return reply({ session_id: "s", session_key: "pair", checkpoint_count: 3, completeness });
    if (path.endsWith("/checkpoints")) return reply({ items, next_cursor: null });
    if (!path.endsWith("/transcript"))
      return reply(items.find((item) => path.endsWith("/" + item.checkpoint_id)));
    const id = path.split("/").at(-2);
    const more = url.searchParams.get("cursor") === "part2";
    if (more && mode === "late") {
      pending = true;
      await wait;
    }
    if (more && mode === "revoked") return route.fulfill({ status: 404 });
    return reply({
      checkpoint_id: id,
      resource_id: more && mode === "resource" ? "other" : "r",
      content_digest: "a".repeat(64),
      byte_start: more ? size + (mode === "gap" ? 1 : 0) : 0,
      byte_end: id === "empty" ? 0 : more ? size + 1 : size,
      text: id === "empty" ? "" : more ? "!" : first,
      truncated: id !== "empty",
      next_cursor: id === "empty" ? null : more && mode !== "repeat" ? "part3" : "part2",
    });
  });
  await page.goto("/en/workspace/traces/streams/st1/sessions/s");
  const panel = page.locator('[data-traces="checkpoints"]');
  const open = panel.getByText("Read transcript");
  const more = panel.getByText("Continue reading");
  const pre = panel.locator("pre");
  await panel.getByText("a", { exact: true }).click();
  await open.click();
  await expect(pre).toBeVisible();
  expect(await pre.textContent()).toBe(first);
  await expect(pre.locator("img")).toHaveCount(0);
  await more.click();
  await expect.poll(() => pending).toBe(true);
  await panel.getByText("b", { exact: true }).click();
  unblock();
  await expect(open).toBeVisible();
  await expect(pre).toHaveCount(0);
  for (mode of ["resource", "gap", "repeat", "revoked"]) {
    await panel.getByRole("button", { name: /Read transcript|Retry/ }).click();
    await more.click();
    await expect(panel.getByRole("alert")).toContainText(
      mode === "revoked" ? "unavailable" : "Data mismatch",
    );
    await expect(pre).toHaveCount(0);
  }
  await panel.getByText("empty", { exact: true }).click();
  await open.click();
  await expect(panel.getByText("Empty transcript")).toBeVisible();
});

test("large UTF-8 pages keep a bounded window and restart at zero", async ({ page, context }) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  const block = "界a".repeat(32768);
  const size = 131072;
  const completeness = { status: "partial", complete: false, redacted: true };
  const item = {
    session_id: "s",
    checkpoint_id: "a",
    checkpoint_key: "snapshot",
    resource_count: 1,
    byte_start: 0,
    byte_end: 6 * size,
    completeness,
  };
  await page.route("**/api/mega/traces/**", (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    const path = url.pathname;
    if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
    if (path.endsWith("/sessions/s"))
      return reply({ session_id: "s", session_key: "large", checkpoint_count: 1, completeness });
    if (path.endsWith("/checkpoints")) return reply({ items: [item], next_cursor: null });
    if (!path.endsWith("/transcript")) return reply(item);
    expect(url.searchParams.get("max_bytes")).toBe(String(size));
    const index = Number(url.searchParams.get("cursor") ?? 0);
    return reply({
      checkpoint_id: "a",
      resource_id: "resource",
      content_digest: "a".repeat(64),
      byte_start: index * size,
      byte_end: (index + 1) * size,
      text: block,
      truncated: index < 5,
      next_cursor: index < 5 ? String(index + 1) : null,
    });
  });
  await page.goto("/en/workspace/traces/streams/st1/sessions/s");
  const panel = page.locator('[data-traces="checkpoints"]');
  await panel.getByText("snapshot", { exact: true }).click();
  await panel.getByRole("combobox").selectOption(String(size));
  await panel.getByText("Read transcript").click();
  for (let i = 0; i < 6; i++) {
    const chunk = panel.locator('pre span[data-start="' + i * size + '"]');
    await expect(chunk).toHaveCount(1);
    expect((await chunk.textContent()) === block).toBe(true);
    await expect(panel.locator("pre span")).toHaveCount(Math.min(i + 1, 4));
    if (i < 5) await panel.getByText("Continue reading").click();
  }
  await expect(panel.getByText("Continue reading")).toHaveCount(0);
  await panel.getByText("Read from start").click();
  await expect(panel.locator('pre span[data-start="0"]')).toHaveCount(1);
  await expect(panel.locator("pre span")).toHaveCount(1);
});

test("retry resumes after a 503 and cross-tab signout clears stale text on failed revalidation", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  const item = {
    session_id: "s",
    checkpoint_id: "a",
    checkpoint_key: "snapshot",
    resource_count: 1,
    byte_start: 0,
    byte_end: 6,
    completeness: { status: "complete", redacted: true },
  };
  const cursors: (string | null)[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/mega/traces/**", async (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    const path = url.pathname;
    if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
    if (path.endsWith("/sessions/s"))
      return reply({
        session_id: "s",
        session_key: "sample",
        checkpoint_count: 1,
        completeness: item.completeness,
      });
    if (path.endsWith("/checkpoints")) return reply({ items: [item], next_cursor: null });
    if (!path.endsWith("/transcript")) return reply(item);
    const cursor = url.searchParams.get("cursor");
    cursors.push(cursor);
    if (cursors.length === 2) return route.fulfill({ status: 503 });
    if (cursor === "third") await wait;
    const offset = cursor === "third" ? 4 : cursor === "second" ? 2 : 0;
    return reply({
      checkpoint_id: "a",
      resource_id: "r",
      content_digest: "a".repeat(64),
      byte_start: offset,
      byte_end: offset + 2,
      text: ["aa", "bb", "cc"][offset / 2],
      truncated: offset < 4,
      next_cursor: offset === 0 ? "second" : offset === 2 ? "third" : null,
    });
  });
  await page.goto("/en/workspace/traces/streams/st1/sessions/s");
  const panel = page.locator('[data-traces="checkpoints"]');
  const more = panel.getByText("Continue reading");
  await panel.getByText("snapshot", { exact: true }).click();
  await panel.getByText("Read transcript").click();
  await expect(panel.locator("pre")).toHaveText("aa");
  await more.click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(panel.locator("pre")).toHaveCount(0);
  await panel.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(panel.locator("pre")).toHaveText("bb");
  expect(cursors).toEqual([null, "second", "second"]);
  await more.click();
  await expect.poll(() => cursors.at(-1)).toBe("third");
  // Send the same storage notification as Better Auth from a second tab,
  // while the original tab cannot confirm the new session.
  let revalidated = false;
  await page.route("**/api/auth/get-session*", (route) => {
    revalidated = true;
    return route.fulfill({ status: 503, json: { message: "offline" } });
  });
  const other = await context.newPage();
  try {
    await other.goto("/en/workspace/traces");
    await other.evaluate(() => {
      localStorage.setItem(
        "better-auth.message",
        JSON.stringify({
          event: "session",
          data: { trigger: "signout" },
          clientId: crypto.randomUUID(),
        }),
      );
    });
    await expect.poll(() => revalidated).toBe(true);
    await expect(page.locator('[data-traces="session-error"]')).toBeVisible();
    release();
    await expect(panel).toHaveCount(0);
    await expect(page.locator("article pre")).toHaveCount(0);
  } finally {
    release();
    await other.close();
  }
});

test("thinking stays collapsed until requested and pages independently of the raw transcript", async ({
  page,
  context,
}) => {
  await context.addCookies(mintSessionCookies().cookies);
  const completeness = { status: "complete", redacted: true };
  const item = {
    session_id: "s",
    checkpoint_id: "a",
    checkpoint_key: "snapshot",
    resource_count: 1,
    byte_start: 0,
    byte_end: 3,
    completeness,
  };
  const cursors: (string | null)[] = [];
  await page.route("**/api/mega/traces/**", (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    const path = url.pathname;
    if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
    if (path.endsWith("/sessions/s"))
      return reply({
        session_id: "s",
        session_key: "pi__session",
        checkpoint_count: 1,
        completeness,
      });
    if (path.endsWith("/checkpoints")) return reply({ items: [item], next_cursor: null });
    if (path.endsWith("/thinking")) {
      const cursor = url.searchParams.get("cursor");
      cursors.push(cursor);
      return reply({
        schema_version: 1,
        checkpoint_id: "a",
        resource_id: "r",
        content_digest: "a".repeat(64),
        block_count: 2,
        items: [
          {
            turn_key: "u1",
            thinking: cursor === "second" ? "second reasoning" : "first reasoning",
            thinkingSignature: "reasoning_content",
          },
        ],
        truncated: cursor !== "second",
        next_cursor: cursor === "second" ? null : "second",
      });
    }
    if (path.endsWith("/transcript"))
      return reply({
        schema_version: 1,
        checkpoint_id: "a",
        resource_id: "r",
        content_digest: "a".repeat(64),
        byte_start: 0,
        byte_end: 3,
        text: "raw",
        truncated: false,
        next_cursor: null,
      });
    return reply(item);
  });
  await page.goto("/en/workspace/traces/streams/st1/sessions/s");
  const panel = page.locator('[data-traces="checkpoints"]');
  await panel.getByText("snapshot", { exact: true }).click();
  const thinking = panel.locator('[data-traces="thinking"]');
  await expect(thinking).not.toHaveAttribute("open", "");
  expect(cursors).toEqual([]);
  await thinking.locator("summary").click();
  await expect(thinking.locator("summary")).toHaveText("Thinking (2)");
  await expect(thinking.locator("pre")).toHaveText("first reasoning");
  await thinking.getByRole("button", { name: /Load more thinking/ }).click();
  await expect(thinking.locator("pre")).toHaveText(["first reasoning", "second reasoning"]);
  expect(cursors).toEqual([null, "second"]);
  await panel.getByText("Read transcript").click();
  await expect(panel.locator("article > pre")).toHaveText("raw");

  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(thinking).not.toHaveAttribute("open", "");
  await expect(thinking.locator("pre")).toHaveCount(0);
  await expect(panel.locator("article > pre")).toHaveCount(0);
  await thinking.locator("summary").click();
  await expect(thinking.locator("pre")).toHaveText("first reasoning");
  expect(cursors).toEqual([null, "second", null]);
});

test("thinking rejects truncation after the accumulated blocks reach block_count", async ({
  page,
  context,
}) => {
  await context.addCookies(mintSessionCookies().cookies);
  const completeness = { status: "complete", redacted: true };
  const item = {
    session_id: "s",
    checkpoint_id: "a",
    checkpoint_key: "snapshot",
    resource_count: 1,
    byte_start: 0,
    byte_end: 0,
    completeness,
  };
  await page.route("**/api/mega/traces/**", (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    const path = url.pathname;
    if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
    if (path.endsWith("/sessions/s"))
      return reply({
        session_id: "s",
        session_key: "pi__session",
        checkpoint_count: 1,
        completeness,
      });
    if (path.endsWith("/checkpoints")) return reply({ items: [item], next_cursor: null });
    if (path.endsWith("/thinking")) {
      const second = url.searchParams.get("cursor") === "second";
      return reply({
        schema_version: 1,
        checkpoint_id: "a",
        resource_id: "r",
        content_digest: "a".repeat(64),
        block_count: 2,
        items: [
          {
            turn_key: "u1",
            thinking: second ? "second reasoning" : "first reasoning",
            thinkingSignature: "reasoning_content",
          },
        ],
        truncated: true,
        next_cursor: second ? "third" : "second",
      });
    }
    return reply(item);
  });
  await page.goto("/en/workspace/traces/streams/st1/sessions/s");
  const panel = page.locator('[data-traces="checkpoints"]');
  await panel.getByText("snapshot", { exact: true }).click();
  const thinking = panel.locator('[data-traces="thinking"]');
  await thinking.locator("summary").click();
  await expect(thinking.locator("pre")).toHaveText("first reasoning");
  await thinking.getByRole("button", { name: /Load more thinking/ }).click();
  await expect(panel.getByRole("alert")).toContainText("Data mismatch");
  await expect(thinking.locator("pre")).toHaveCount(0);
  await expect(thinking.getByRole("button", { name: /Load more thinking/ })).toHaveCount(0);
});

for (const revokedReader of ["transcript", "thinking"] as const) {
  test(`${revokedReader} revocation clears both readers and aborts the other request`, async ({
    page,
    context,
  }) => {
    await context.addCookies(mintSessionCookies().cookies);
    const completeness = { status: "complete", redacted: true };
    const item = {
      session_id: "s",
      checkpoint_id: "a",
      checkpoint_key: "snapshot",
      resource_count: 1,
      byte_start: 0,
      byte_end: 6,
      completeness,
    };
    let transcriptPending = false;
    let thinkingPending = false;
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const failedRequests: string[] = [];
    page.on("requestfailed", (request) => failedRequests.push(request.url()));
    await page.route("**/api/mega/traces/**", async (route) => {
      const url = new URL(route.request().url());
      const reply = (data: unknown) => route.fulfill({ json: { data } });
      const path = url.pathname;
      if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
      if (path.endsWith("/sessions/s"))
        return reply({
          session_id: "s",
          session_key: "pi__session",
          checkpoint_count: 1,
          completeness,
        });
      if (path.endsWith("/checkpoints")) return reply({ items: [item], next_cursor: null });
      if (path.endsWith("/thinking")) {
        const second = url.searchParams.get("cursor") === "second";
        if (second && revokedReader === "thinking") return route.fulfill({ status: 401 });
        if (second) {
          thinkingPending = true;
          await wait;
        }
        const response = reply({
          schema_version: 1,
          checkpoint_id: "a",
          resource_id: "r",
          content_digest: "a".repeat(64),
          block_count: 2,
          items: [
            {
              turn_key: "u1",
              thinking: second ? "second reasoning" : "first reasoning",
              thinkingSignature: "reasoning_content",
            },
          ],
          truncated: !second,
          next_cursor: second ? null : "second",
        });
        return second ? response.catch(() => undefined) : response;
      }
      if (path.endsWith("/transcript")) {
        const second = url.searchParams.get("cursor") === "second";
        if (second && revokedReader === "transcript") return route.fulfill({ status: 404 });
        if (second) {
          transcriptPending = true;
          await wait;
        }
        const response = reply({
          schema_version: 1,
          checkpoint_id: "a",
          resource_id: "r",
          content_digest: "a".repeat(64),
          byte_start: second ? 3 : 0,
          byte_end: second ? 6 : 3,
          text: second ? "end" : "raw",
          truncated: !second,
          next_cursor: second ? null : "second",
        });
        return second ? response.catch(() => undefined) : response;
      }
      return reply(item);
    });
    try {
      await page.goto("/en/workspace/traces/streams/st1/sessions/s");
      const panel = page.locator('[data-traces="checkpoints"]');
      await panel.getByText("snapshot", { exact: true }).click();
      const thinking = panel.locator('[data-traces="thinking"]');
      await thinking.locator("summary").click();
      await expect(thinking.locator("pre")).toHaveText("first reasoning");
      await panel.getByText("Read transcript").click();
      await expect(panel.locator("article > pre")).toHaveText("raw");
      if (revokedReader === "transcript") {
        await thinking.getByRole("button", { name: /Load more thinking/ }).click();
        await expect.poll(() => thinkingPending).toBe(true);
      } else {
        await panel.getByText("Continue reading").click();
        await expect.poll(() => transcriptPending).toBe(true);
      }
      if (revokedReader === "transcript") {
        await panel.getByText("Continue reading").click();
      } else {
        await thinking.getByRole("button", { name: /Load more thinking/ }).click();
      }
      await expect(panel.getByRole("alert")).toBeVisible();
      await expect(thinking.locator("pre")).toHaveCount(0);
      await expect(panel.locator("article > pre")).toHaveCount(0);
      const abortedPath = revokedReader === "transcript" ? "/thinking" : "/transcript";
      await expect
        .poll(() => failedRequests.some((url) => new URL(url).pathname.endsWith(abortedPath)))
        .toBe(true);
    } finally {
      release();
    }
  });
}
