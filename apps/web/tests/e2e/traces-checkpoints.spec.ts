import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test("mobile keyboard pagination and no transcript prefetch", async ({ page, context }) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  await page.setViewportSize({ width: 390, height: 844 });
  let transcripts = 0;
  let checkpointCount = 2;
  const completeness = { status: "complete", redacted: true };
  const a = {
    session_id: "s",
    checkpoint_id: "a",
    checkpoint_key: "First",
    resource_count: 0,
    completeness,
  };
  const b = {
    ...a,
    checkpoint_id: "b",
    checkpoint_key: "Second",
    completeness: { ...completeness, status: "partial", complete: false },
    resource_count: 1,
    byte_start: 0,
    byte_end: 5,
  };
  await page.route("**/api/mega/traces/**", (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    const path = url.pathname;
    if (path.endsWith("capabilities")) return reply({ snapshot_read_version: 2 });
    if (path.endsWith("/sessions/s"))
      return reply({
        session_id: "s",
        session_key: "pair",
        checkpoint_count: checkpointCount,
        completeness: { ...completeness, status: "incomplete_session" },
      });
    if (path.endsWith("/checkpoints"))
      return reply(
        url.searchParams.get("cursor") === "more"
          ? { items: [b], next_cursor: null }
          : { items: [a], next_cursor: "more" },
      );
    if (path.endsWith("/checkpoints/a")) return reply(a);
    if (path.endsWith("/checkpoints/b")) return reply(b);
    transcripts++;
    return route.fulfill({ status: 404 });
  });
  await page.goto("/en/workspace/traces/streams/st1/sessions/s");
  const panel = page.locator('[data-traces="checkpoints"]');
  await panel.getByRole("button", { name: /First ·/ }).press("Enter");
  await expect(panel.getByText("No readable transcript")).toBeVisible();
  checkpointCount = 3;
  await panel.getByText("Next page").press("Enter");
  await panel.getByRole("button", { name: /Second/ }).press("Space");
  await expect(panel.getByText("Read transcript")).toBeVisible();
  await expect(panel).toContainText("Session identity unavailable");
  await expect(panel).toContainText("Partial capture");
  await expect(panel).toContainText("2 Checkpoints");
  await panel.getByText("First page").press("Enter");
  await expect(panel).toContainText("3 Checkpoints");
  expect(transcripts).toBe(0);
});
