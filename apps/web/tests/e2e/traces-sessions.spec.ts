import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test("a late page never overwrites a new session filter", async ({ page, context }) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests: URLSearchParams[] = [];
  await page.route("**/api/mega/traces/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("capabilities"))
      return route.fulfill({ json: { data: { snapshot_read_version: 2 } } });
    const q = url.searchParams;
    requests.push(q);
    if (q.get("agent") === "previous") await wait;
    if (q.get("cursor")) return route.fulfill({ status: 400 });
    return route.fulfill({
      json: {
        data: {
          items: [
            {
              session_id: "real",
              session_key: q.get("agent") ?? "initial",
              checkpoint_count: 2,
              code_link: null,
            },
          ],
          next_cursor: "page2",
        },
      },
    });
  });
  await page.goto("/en/workspace/traces/streams/st1");
  const panel = page.locator('[data-traces="sessions"]');
  await expect(panel.getByText("initial")).toBeVisible();
  const apply = panel.getByText("Apply filters");
  await panel.locator("[name=agent]").fill("previous");
  await apply.click();
  await expect.poll(() => requests.at(-1)?.get("agent")).toBe("previous");
  const filters = {
    agent: "current",
    session: "raw key",
    code_commit: "a".repeat(40),
    since: "2026-01-01T00:00:00Z",
    until: "2026-01-02T00:00:00Z",
  };
  for (const [name, value] of Object.entries(filters))
    await panel.locator("[name=" + name + "]").fill(value);
  await apply.click();
  const result = panel.getByRole("link", { name: /current/ });
  await expect(result).toHaveAttribute("href", "/en/workspace/traces/streams/st1/sessions/real");
  expect(Object.fromEntries(requests.at(-1)!)).toEqual(filters);
  release();
  await panel.getByText("Next page").click();
  await expect(panel.getByRole("alert")).toContainText("restart pagination");
  await panel.getByText("Retry").click();
  await expect(result).toBeVisible();
  expect(requests.at(-1)?.has("cursor")).toBe(false);
});

test("503 retries the same cursor and a non-adjacent cycle resets on restart", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await context.addCookies(mintSessionCookies().cookies);
  const seen: (string | null)[] = [];
  await page.route("**/api/mega/traces/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("capabilities"))
      return route.fulfill({ json: { data: { snapshot_read_version: 2 } } });
    const cursor = url.searchParams.get("cursor");
    seen.push(cursor);
    if (seen.length === 2) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        data: {
          items: [{ session_id: "real", session_key: cursor ?? "start", checkpoint_count: 1 }],
          next_cursor: cursor === "A" ? "B" : "A",
        },
      },
    });
  });
  await page.goto("/en/workspace/traces/streams/st1");
  const panel = page.locator('[data-traces="sessions"]');
  const next = panel.getByText("Next page");
  await next.click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await panel.getByText("Retry").click();
  await expect(panel.getByText("A", { exact: true })).toBeVisible();
  await next.click();
  await expect(panel.getByRole("alert")).toContainText("restart pagination");
  await expect(next).toHaveCount(0);
  await panel.getByText("Retry").click();
  await expect(panel.getByText("start", { exact: true })).toBeVisible();
  await next.click();
  await expect(panel.getByText("A", { exact: true })).toBeVisible();
  expect(seen).toEqual([null, "A", "A", "B", null, "A"]);
});
