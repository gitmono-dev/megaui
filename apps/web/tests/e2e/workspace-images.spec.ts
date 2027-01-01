import { expect, test } from "@playwright/test";
import { mintSessionCookies } from "./helpers/session";

test("shows image repositories and their tags", async ({ page, context }) => {
  await context.addCookies(mintSessionCookies().cookies);
  await page.route("**/api/mega/channels**", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/mega/cls**", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/mega/images**", route => {
    const url = new URL(route.request().url());
    const isTags = url.pathname.endsWith("/tags");
    const isNext = url.searchParams.has("after");
    return route.fulfill({ json: { data: isTags ? { items: ["v1", "latest"], next: null } : isNext ? { items: ["team/other"], next: null } : { items: ["team/image"], next: "team/image" } } });
  });
  await page.goto("/en/workspace/images");
  await expect(page.getByRole("link", { name: "Images" })).toBeVisible();
  await expect(page.getByRole("button", { name: "team/image" })).toBeVisible();
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByRole("button", { name: "team/other" })).toBeVisible();
  await page.getByRole("button", { name: "team/image" }).click();
  await expect(page.getByRole("heading", { name: "team/image" })).toBeVisible();
  await expect(page.getByText("latest", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "All repositories" }).click();
  await expect(page.getByRole("button", { name: "team/image" })).toBeVisible();
});

test("shows registry failure without treating it as an empty catalog", async ({ page, context }) => {
  await context.addCookies(mintSessionCookies().cookies);
  await page.route("**/api/mega/images**", route => route.fulfill({ status: 503, json: { error: { message: "unavailable" } } }));
  await page.goto("/en/workspace/images");
  await expect(page.locator('[data-mega-images="page"]').getByRole("alert")).toContainText("registry is unavailable");
  await expect(page.getByText("No image repositories found.")).toHaveCount(0);
});

test("shows disabled notice without retry button when mega2 has not enabled OCI registry", async ({ page, context }) => {
  await context.addCookies(mintSessionCookies().cookies);
  await page.route("**/api/mega/images**", route => route.fulfill({ json: { data: { items: [], next: null, serviceDisabled: true } } }));
  await page.goto("/en/workspace/images");
  await expect(page.locator('[data-mega-images="disabled"]')).toContainText("Mega2 has not enabled the image registry service.");
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("allows guests to browse image repositories and tags without signing in", async ({ page }) => {
  await page.route("**/api/mega/images**", route => {
    const url = new URL(route.request().url());
    const isTags = url.pathname.endsWith("/tags");
    return route.fulfill({
      json: {
        data: isTags
          ? { items: ["v1", "latest"], next: null }
          : { items: ["team/public-image"], next: null },
      },
    });
  });
  await page.goto("/en/workspace/images");
  await expect(page).toHaveURL(/\/en\/workspace\/images$/);
  await expect(page.locator('[data-mega-shell="rail-signin"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "team/public-image" })).toBeVisible();
  await page.getByRole("button", { name: "team/public-image" }).click();
  await expect(page.getByRole("heading", { name: "team/public-image" })).toBeVisible();
  await expect(page.getByText("latest", { exact: true })).toBeVisible();
});
