import { expect, test } from "@playwright/test";

import { mintSessionCookies } from "./helpers/session";
import { e2eBaseURL } from "./helpers/base-url";

/**
 * WA-08 e2e: code root + path views (stub BFF; live DEP-02 optional).
 */

const SAMPLE_WORKSPACE = {
  id: "mega",
  name: "Mega",
  description: "",
  defaultBranch: "main",
  headSha: "abc123",
  starred: false,
  packages: [],
};

const SAMPLE_ROOT_ENTRIES = [
  {
    name: "packages",
    path: "packages",
    kind: "directory",
    lastCommitMessage: "init",
    updatedAt: "2026-01-01T00:00:00.000Z",
    author: {
      id: "u1",
      displayName: "Ada",
      email: "ada@example.com",
      avatarInitials: "A",
    },
  },
  {
    name: "README.md",
    path: "README.md",
    kind: "file",
    lastCommitMessage: "docs",
    updatedAt: "2026-01-01T00:00:00.000Z",
    author: {
      id: "u1",
      displayName: "Ada",
      email: "ada@example.com",
      avatarInitials: "A",
    },
  },
];

const SAMPLE_TREE = [
  {
    name: "README.md",
    path: "README.md",
    kind: "file",
  },
  {
    name: "packages",
    path: "packages",
    kind: "directory",
    children: [],
  },
];

const SAMPLE_SOURCE = {
  path: "README.md",
  language: "markdown",
  content: "# Hello\n\nWorld\n",
  lines: 3,
  sizeBytes: 16,
};

async function stubCodeApis(
  page: import("@playwright/test").Page,
  options?: { failRootEntries?: boolean },
): Promise<void> {
  await page.route("**/api/mega/workspace", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: SAMPLE_WORKSPACE }),
    });
  });
  await page.route("**/api/mega/root-entries", async (route) => {
    if (options?.failRootEntries) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "MEGA_INTERNAL_ERROR", messageKey: "errors.mega.internal", message: "down" },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: SAMPLE_ROOT_ENTRIES }),
    });
  });
  await page.route("**/api/mega/cls**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [] }),
    });
  });
  await page.route("**/api/mega/issues**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: { items: [], total: 0, offset: 0, limit: 50 } }),
    });
  });
  await page.route("**/api/mega/home", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          kpis: {
            reviewsRequested: 0,
            mentions: 0,
            myOpenIssues: 0,
            mainCI: "skipped",
            agentSessionsToday: 0,
          },
          cards: {
            reviewRequests: [],
            assignedIssues: [],
            activity: [],
            releases: [],
            agentThreads: [],
            docs: [],
            channels: [],
            quickLinks: [],
          },
        },
      }),
    });
  });
  await page.route("**/api/mega/code-tree**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: SAMPLE_TREE }),
    });
  });
  await page.route("**/api/mega/source-file**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: SAMPLE_SOURCE }),
    });
  });
  await page.route("**/api/mega/readme**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          { type: "heading", level: 1, text: "Hello" },
          { type: "paragraph", text: "World" },
        ],
      }),
    });
  });
  const date = "2026-01-01T00:00:00.000Z";
  await page.route(/\/api\/mega\/code-history(?:\?page=1)?$/, route => route.fulfill({ json: { data: {
    total: 2, items: [
      { sha: "a".repeat(40), message: "Add project", author: "Ada", date },
      { sha: "b".repeat(40), message: "Initial commit", author: "", date },
    ],
  } } }));
  await page.route("**/api/mega/code-tags", route => route.fulfill({ json: { data: [{ name: "v1.1", date }] } }));
  await page.route("**/api/mega/code-readme", route => route.fulfill({ json: { data: { markdown: "" } } }));
  // Rail noise
  await page.route("**/api/mega/channels**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [] }) });
  });
  await page.route("**/api/mega/notifications/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: { count: 0 } }),
    });
  });
}

test.describe("WA-08 workspace code", () => {
  test("stub: code root renders workspace header and root table", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);

    await page.goto("/en/workspace/code");
    await expect(page.locator('[data-mega-code="page"]')).toBeVisible();
    await expect(page.locator('[data-mega-code="workspace-name"]')).toHaveText("Mega");
    await expect(page.locator('[data-mega-code="root-table"]')).toBeVisible();
    const row = page.locator('[data-mega-code="root-row"]').first();
    await expect(row).toBeVisible();
    await expect(row).toContainText("init");
    await expect(row.locator("time")).toHaveAttribute("datetime", SAMPLE_ROOT_ENTRIES[0]!.updatedAt);
    const history = page.locator('[data-mega-code="history"]');
    await expect(history).toContainText("Add project");
    await expect(history).toContainText("aaaaaaa");
    await expect(history.getByRole("link", { name: "aaaaaaa" })).toHaveAttribute("href", "/en/workspace/commits/" + "a".repeat(40));
    await expect(page.locator('[data-mega-code="tags"]')).toContainText("v1.1");
    await expect(page.locator('[data-mega-code="contributors"]')).toContainText("Ada");
    await expect(page.locator('[data-mega-code="root-readme"]')).toContainText("Hello");
    await expect(page.locator('[data-mega-code="guide"]')).toHaveCount(0);
    await expect(page.locator('[data-mega-code="contributors"]')).toContainText("1 commit");
    await history.getByRole("link", { name: "2 commits" }).click();
    await expect(page).toHaveURL(/\/workspace\/commits$/);
    await expect(page.locator('[data-mega-code="commits"]')).toContainText("Initial commit");
    await expect(page.locator('[data-mega-code="commits"]')).toContainText("System commit");

    await context.close();
  });

  test("stub: commit SHA opens a paged diff with PR attribution and parent links", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);
    const sha = "a".repeat(40);
    const parent = "b".repeat(40);
    await page.route("**/api/mega/code-history/" + sha + "**", route => {
      const second = new URL(route.request().url()).searchParams.get("page") === "2";
      const path = second ? "other.ts" : "src.ts";
      return route.fulfill({ json: { data: {
        sha, parents: [parent], author: "Ada", message: "Add project", gitAuthor: "mega",
        gitMessage: "cl merge generated commit", committer: "mega", date: "2026-01-01T00:00:00.000Z",
        changeList: { number: 7, publicId: "abcdefgh1234" }, total: 6, limit: 5,
        files: [{ path, data: "--- a/" + path + "\n+++ b/" + path + "\n@@ -1 +1 @@\n-old\n+new\n" }],
      } } });
    });
    await page.goto("/en/workspace/code");
    await page.locator('[data-mega-code="history"]').getByRole("link", { name: "aaaaaaa" }).click();
    await expect(page).toHaveURL(new RegExp("/commits/" + sha + "$"));
    const detail = page.locator('[data-mega-code="commit-detail"]');
    await expect(detail).toContainText("Ada");
    await expect(detail).toContainText("Git author · mega");
    await expect(detail.getByRole("link", { name: "!7" })).toHaveAttribute("href", "/en/workspace/cls/abcdefgh1234");
    await expect(detail.getByRole("link", { name: "bbbbbbb" })).toHaveAttribute("href", "/en/workspace/commits/" + parent);
    const summary = detail.locator("summary");
    await expect(summary).toContainText("src.ts");
    await summary.click();
    await expect(detail.locator("details")).not.toHaveAttribute("open", "");
    await summary.click();
    await expect(detail.locator("details")).toHaveAttribute("open", "");
    await detail.getByRole("button", { name: "Split" }).click();
    await expect(detail.getByRole("button", { name: "Split" })).toHaveAttribute("aria-pressed", "true");
    await detail.getByRole("link", { name: "Next" }).first().click();
    await expect(detail.locator("summary")).toContainText("other.ts");
    await context.close();
  });

  test("stub: directory guide and recent artifacts yield to a configured README", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL(), viewport: { width: 390, height: 860 } });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);
    await page.route("**/api/mega/root-entries", route => route.fulfill({ json: { data:
      ["artifact", "project"].map(name => ({ ...SAMPLE_ROOT_ENTRIES[0], name, path: name })),
    } }));
    await page.route("**/api/mega/code-changes?path=artifact", route => route.fulfill({ json: { data: [
      { name: ".gitkeep", updatedAt: "2026-01-03T00:00:00Z" },
      { name: "build 1", updatedAt: "2026-01-01T00:00:00Z" },
      { name: "build 2", updatedAt: "2026-01-02T00:00:00Z" },
    ] } }));
    await page.goto("/zh-CN/workspace/code");
    const guide = page.locator('[data-mega-code="guide"]');
    await expect(guide).toContainText("project/");
    await expect(guide).not.toContainText("model/");
    const artifacts = page.locator('[data-mega-code="artifacts"]');
    await expect(artifacts.locator("div > a")).toHaveText(["build 2", "build 1"]);
    await expect(artifacts.getByText("build 2")).toHaveAttribute("href", "/zh-CN/workspace/code/artifact/build%202");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.route("**/api/mega/code-readme", route => route.fulfill({ json: { data: { markdown: "# Team guide" } } }));
    await page.reload();
    await expect(page.locator('[data-mega-code="root-readme"]')).toContainText("Team guide");
    await expect(guide).toHaveCount(0);
    await context.close();
  });

  test("stub: mega2-style root-entries failure shows alert + retry", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page, { failRootEntries: true });

    await page.goto("/en/workspace/code");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator('[data-mega-code="retry"]')).toBeVisible();

    await context.close();
  });

  test("stub: file path renders tree + blob/preview", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);

    await page.goto("/en/workspace/code/README.md");
    await expect(page.locator('[data-mega-code="tree"]')).toBeVisible();
    await expect(page.locator('[data-mega-code="breadcrumb"]')).toContainText("README.md");
    await expect(page.locator('[data-mega-code="readme"], [data-mega-code="blob"]').first()).toBeVisible({
      timeout: 15_000,
    });

    await context.close();
  });

  test("zh-CN code root renders bilingual shell", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);

    await page.goto("/zh-CN/workspace/code");
    await expect(page.locator('[data-mega-code="page"]')).toBeVisible();
    await expect(page.locator('[data-mega-code="workspace-name"]')).toBeVisible();

    await context.close();
  });

  test("stub: binary blob shows binary fallback", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);
    await page.route("**/api/mega/source-file**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            path: "asset.bin",
            language: "plaintext",
            content: `png\u0000binary-bytes`,
            lines: 1,
            sizeBytes: 16,
          },
        }),
      });
    });
    await page.route("**/api/mega/code-tree**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ name: "asset.bin", path: "asset.bin", kind: "file" }],
        }),
      });
    });

    await page.goto("/en/workspace/code/asset.bin?tab=code");
    await expect(page.locator('[data-mega-code="blob"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-mega-blob="binary-fallback"]')).toBeVisible();

    await context.close();
  });

  test("stub: oversized file forces plaintext blob", async ({ browser }) => {
    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await stubCodeApis(page);
    const big = "line\n".repeat(5_001);
    await page.route("**/api/mega/source-file**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            path: "big.txt",
            language: "plaintext",
            content: big,
            lines: 5_001,
            sizeBytes: big.length,
          },
        }),
      });
    });
    await page.route("**/api/mega/code-tree**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ name: "big.txt", path: "big.txt", kind: "file" }],
        }),
      });
    });

    await page.goto("/en/workspace/code/big.txt?tab=code");
    await expect(page.locator('[data-mega-blob="plaintext"]')).toBeVisible({ timeout: 15_000 });

    await context.close();
  });

  test("live mega2 code root (DEP-02 optional)", async ({ browser }) => {
    test.skip(
      !process.env.MEGA2_PUBLIC_BASE_URL,
      "Set MEGA2_PUBLIC_BASE_URL and ensure DEP-02 stack for live code e2e",
    );
    let openapiOk: boolean;
    try {
      const probe = await fetch(
        `${process.env.MEGA2_PUBLIC_BASE_URL!.replace(/\/$/, "")}/api/openapi.json`,
        { signal: AbortSignal.timeout(2000) },
      );
      openapiOk = probe.ok;
    } catch {
      openapiOk = false;
    }
    test.skip(!openapiOk, "mega2 openapi probe failed — skip live code e2e");

    const { cookies } = await mintSessionCookies();
    const context = await browser.newContext({ baseURL: e2eBaseURL() });
    await context.addCookies(cookies);
    const page = await context.newPage();
    await page.goto("/en/workspace/code");
    await expect(page.locator('[data-mega-code="page"]')).toBeVisible({ timeout: 20_000 });
    await context.close();
  });
});
