import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test("localized navigation, version gate, target resolution, pagination and retry", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  let live = false;
  const paths: string[] = [];
  await page.route("**/api/mega/traces/**", (route) => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    if (url.pathname.endsWith("/capabilities"))
      return reply({ snapshot_read_version: live ? 2 : 1 });
    if (url.pathname.endsWith("/targets/resolve")) {
      const path = url.searchParams.get("path")!;
      paths.push(path);
      if (path === "/none") return route.fulfill({ status: 404 });
      return reply({ target_id: "t1" });
    }
    expect(url.pathname).toBe("/api/mega/traces/targets/t1/streams");
    const cursor = url.searchParams.get("cursor");
    return reply({
      items: [
        {
          stream_id: cursor ? "st2" : "st1",
          source: "libra",
          owner: "sam",
          accepted_tip: "aa",
          indexed_tip: "bb",
        },
      ],
      next_cursor: cursor ? null : "next",
    });
  });
  await page.goto("/en/workspace/traces");
  await expect(page.getByRole("link", { name: "Traces", exact: true }).first()).toBeVisible();
  const panel = page.locator('[data-traces="streams"]');
  await panel.getByRole("textbox").fill("/a & b");
  await panel.getByRole("button").click();
  await expect(panel.getByRole("alert")).toContainText("unavailable");
  expect(paths).toEqual([]);
  live = true;
  await panel.getByText("Retry").click();
  await expect(panel.getByText("Indexing")).toBeVisible();
  await panel.getByText("Next page").click();
  await expect(panel.getByText("st2")).toBeVisible();
  await panel.getByRole("textbox").fill("/new");
  await panel.getByText("Browse streams").click();
  await expect(panel.getByText("st1")).toBeVisible();
  expect(paths).toEqual(["/a & b", "/a & b", "/new"]);
  await panel.getByRole("textbox").fill("/none");
  await panel.getByText("Browse streams").click();
  await expect(panel.getByRole("alert")).toContainText("resource is unavailable");
  await page.goto("/zh-CN/workspace/traces");
  await expect(page.getByRole("link", { name: "追踪记录", exact: true }).first()).toBeVisible();
});
