import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test("legacy demo never exposes fabricated session details", async ({ page }) => {
  await page.context().addCookies(mintSessionCookies().cookies);
  for (const path of ["sess_demo", "sess_demo?streamId=real", "unknown"]) {
    const response = await page.request.get("/api/mega/sessions/" + path);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain("Investigate flaky CI");
  }
  await page.goto("/en/workspace/sessions/sess_demo");
  await expect(page.locator('[data-mega-session="not-found"]')).toBeVisible();
  await expect(page.locator('[data-mega-session="usage"]')).toHaveCount(0);
  await expect(page.locator('[data-mega-session="not-found"] a')).toHaveAttribute(
    "href",
    "/en/workspace/traces",
  );
  await page.route("**/api/mega/traces/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("capabilities")
      ? { snapshot_read_version: 2 }
      : path.endsWith("checkpoints")
        ? { items: [], next_cursor: null }
        : {
            session_id: "real",
            session_key: "Actual session",
            checkpoint_count: 0,
            completeness: { status: "complete" },
          };
    return route.fulfill({ json: { data } });
  });
  for (const alias of ["old", "b.b", "fallback:1234", "unsupported:abc.def"]) {
    const encoded = encodeURIComponent(alias);
    await page.route(`**/api/mega/sessions/${encoded}?streamId=actual`, (route) =>
      route.fulfill({ json: { data: { session_id: "real", title: "Actual session" } } }),
    );
    await page.goto(`/en/workspace/sessions/${encoded}?streamId=actual`);
    await expect(page).toHaveURL(/\/workspace\/traces\/streams\/actual\/sessions\/real$/);
    await expect(page.locator('[data-traces="checkpoints"] h1')).toHaveText("Actual session");
  }
});
