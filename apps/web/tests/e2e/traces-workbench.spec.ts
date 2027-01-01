import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

for (const width of [1440, 390]) {
  test("inline trace review and navigation at " + width, async ({ page, context }) => {
    await context.addCookies(mintSessionCookies().cookies);
    await page.setViewportSize({ width, height: 844 });
    const sha = "a".repeat(40);
    const completeness = { status: "partial", redacted: true };
    const text = JSON.stringify({ message: { role: "user", content: "Review the patch" } });
    let reads = 0;
    await page.route("**/api/mega/traces/**", route => {
      const path = new URL(route.request().url()).pathname;
      const reply = (data: unknown) => route.fulfill({ json: { data } });
      const list = (items: unknown[]) => reply({ items, next_cursor: null });
      if (path.endsWith("/capabilities")) return reply({ snapshot_read_version: 2 });
      if (path.endsWith("/resolve")) return reply({ target_id: "t" });
      if (path.endsWith("/streams")) return list([{ stream_id: "st", status: "indexed" }]);
      const sessions = ["a", "b"].map(session_id => ({
        session_id, session_key: "pi__" + session_id, checkpoint_count: session_id === "a" ? 1 : 12,
        code_link: sha, completeness,
      }));
      if (path.endsWith("/sessions")) return list(sessions);
      const session = sessions[path.includes("/sessions/b") ? 1 : 0]!;
      if (path.endsWith("/sessions/" + session.session_id)) return reply(session);
      const checkpoints = Array.from({ length: session.checkpoint_count }, (_, index) => ({
        session_id: session.session_id, checkpoint_id: "c" + index, checkpoint_key: "snapshot-" + index,
        byte_start: 0, byte_end: text.length, resource_count: 1, completeness,
      }));
      if (path.endsWith("/checkpoints")) return list(checkpoints);
      if (path.endsWith("/transcript")) {
        reads++;
        return reply({ checkpoint_id: "c0", resource_id: "r", content_digest: "b".repeat(64),
          byte_start: 0, byte_end: text.length, text, truncated: false, next_cursor: null });
      }
      return reply(checkpoints.find(item => path.endsWith("/" + item.checkpoint_id)));
    });
    await page.route("**/api/mega/code-history/**", route => route.fulfill({ json: { data: {
      sha, message: "Linked change", total: 1, limit: 5, files: [{ path: "file.rs", data: "+new" }],
      changeList: { publicId: "cl1", number: 12 },
    } } }));
    await page.goto("/en/workspace/traces");
    await page.getByLabel("Project path").fill("/project");
    await page.getByText("Browse streams").click();
    const sessions = page.locator('[data-traces="sessions"]');
    const panel = page.locator('[data-traces="checkpoints"]');
    await sessions.getByText("pi__a").click();
    await expect(panel.getByText("Read transcript")).toBeVisible();
    expect(reads).toBe(0);
    await panel.getByText("Read transcript").click();
    await expect(panel.getByText("Review the patch", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Raw", exact: true }).click();
    await expect(panel.locator('[data-traces="raw"]')).toHaveText(text);
    await panel.getByText("Review changes").click();
    await panel.getByText("file.rs").click();
    await expect(panel.getByText("+new")).toBeVisible();
    await expect(panel.getByText("CL !12")).toHaveAttribute("href", "/en/workspace/cls/cl1");
    if (width === 390) await panel.getByText("Sessions", { exact: true }).click();
    await sessions.getByText("pi__b").click();
    await expect(panel.getByText("snapshot-11")).toBeAttached();
    await expect(panel.locator("pre")).toHaveCount(0);
    await expect(page).toHaveURL(/streams\/st\/sessions\/b$/);
    expect(reads).toBe(1);
  });
}
