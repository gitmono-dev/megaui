import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getTranslation } from "@megaui/i18n";
import {
  buildPageNumbers,
  buildPullCommand,
  buildPushCommand,
  formatBytes,
  formatPlatform,
  formatRelativeTime,
  shortDigest,
} from "@/app/[lang]/workspace/images/components/image-format";
import { ImageRepoList } from "@/app/[lang]/workspace/images/components/image-repo-list";
import { ImageRepoDetail } from "@/app/[lang]/workspace/images/components/image-repo-detail";
import type {
  ImageRepositoryDetailResponse,
  ImageRepositorySummary,
} from "@/app/[lang]/workspace/images/types";

it("uses the full workspace width for the image repository list and detail views", () => {
  const css = readFileSync(new URL("../../app/[lang]/workspace/images/images.module.css", import.meta.url), "utf8");
  const page = css.match(/\.page\s*\{([^}]*)\}/)?.[1];
  const containers = css.match(/\.listContainer\s*,\s*\.detailContainer\s*\{([^}]*)\}/)?.[1];

  expect(page).toMatch(/(?:^|;)\s*width:\s*100%\s*;/);
  expect(page).not.toMatch(/max-width\s*:/);
  expect(page).not.toMatch(/margin:\s*0\s+auto/);
  expect(containers).toMatch(/(?:^|;)\s*width:\s*100%\s*;/);
  expect(containers).toMatch(/min-width:\s*0\s*;/);
});

describe("image formatting helpers", () => {
  it("formats byte sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(38_679_789)).toBe("36.9 MB");
    expect(formatBytes(1_395_864_371)).toBe("1.3 GB");
    expect(formatBytes(null)).toBe("—");
  });

  it("formats relative push timestamps in en and zh-CN", () => {
    const en = getTranslation("en").workspace.images;
    const zh = getTranslation("zh-CN").workspace.images;
    const now = Date.parse("2026-12-06T15:00:00Z");

    expect(formatRelativeTime("2026-12-06T14:59:45Z", en, now)).toBe("just now");
    expect(formatRelativeTime("2026-12-06T14:40:00Z", en, now)).toBe("20 min ago");
    expect(formatRelativeTime("2026-12-06T10:00:00Z", en, now)).toBe("about 5 hours ago");
    expect(formatRelativeTime("2026-12-05T15:00:00Z", en, now)).toBe("1 day ago");

    expect(formatRelativeTime("2026-12-06T10:00:00Z", zh, now)).toBe("约 5 小时前");
    expect(formatRelativeTime("2026-12-05T15:00:00Z", zh, now)).toBe("1 天前");
  });

  it("formats digests, platforms, docker commands, and page numbers", () => {
    expect(shortDigest("sha256:2f04c09c8068dd68d343d6333c088997")).toBe("sha256:2f04c09c8068");
    expect(formatPlatform({ os: "linux", architecture: "arm64" })).toBe("linux/arm64");
    expect(formatPlatform({ os: "linux", architecture: "arm", variant: "v7" })).toBe("linux/arm/v7");
    expect(buildPushCommand("127.0.0.1:19180", "local/mega2")).toBe(
      "docker push 127.0.0.1:19180/local/mega2:tagname",
    );
    expect(buildPullCommand("127.0.0.1:19180", "local/mega2", "local")).toBe(
      "docker pull 127.0.0.1:19180/local/mega2:local",
    );
    expect(buildPageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(buildPageNumbers(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  });
});

describe("ImageRepoList", () => {
  const repos: ImageRepositorySummary[] = [
    {
      name: "local/mega2",
      latestTag: "local",
      lastPushedAt: "2026-12-06T14:52:31Z",
      tagCount: 2,
      repositorySizeBytes: 51_200_000,
    },
    {
      name: "local/redis",
      latestTag: "8.10.1-alpine3.23",
      lastPushedAt: "2026-12-06T14:50:00Z",
      tagCount: 1,
      repositorySizeBytes: 38_679_789,
    },
  ];

  it("renders latest tag, size, last pushed column, and pagination controls", () => {
    const html = renderToStaticMarkup(
      <ImageRepoList
        text={getTranslation("en").workspace.images}
        locale="en"
        search=""
        onSearchChange={vi.fn()}
        repositories={repos}
        total={8}
        page={1}
        perPage={5}
        isPaginatedMode
        isPending={false}
        isFetching={false}
        isError={false}
        serviceDisabled={false}
        hasLegacyMore={false}
        isFetchingLegacyMore={false}
        onRetry={vi.fn()}
        onPageChange={vi.fn()}
        onPerPageChange={vi.fn()}
        onLoadMoreLegacy={vi.fn()}
        onSelectRepository={vi.fn()}
      />,
    );
    expect(html).toContain("local/mega2");
    expect(html).toContain("8.10.1-alpine3.23");
    expect(html).toContain("36.9 MB");
    expect(html).toContain("Last pushed");
    expect(html).toContain("Showing 1–2 of 8");
    expect(html).toContain("Previous");
    expect(html).toContain("Next");
  });

  it("renders Load more button in legacy cursor mode", () => {
    const html = renderToStaticMarkup(
      <ImageRepoList
        text={getTranslation("en").workspace.images}
        locale="en"
        search=""
        onSearchChange={vi.fn()}
        repositories={[{ name: "team/image", latestTag: null, lastPushedAt: null, tagCount: null, repositorySizeBytes: null }]}
        total={undefined}
        page={1}
        perPage={10}
        isPaginatedMode={false}
        isPending={false}
        isFetching={false}
        isError={false}
        serviceDisabled={false}
        hasLegacyMore
        isFetchingLegacyMore={false}
        onRetry={vi.fn()}
        onPageChange={vi.fn()}
        onPerPageChange={vi.fn()}
        onLoadMoreLegacy={vi.fn()}
        onSelectRepository={vi.fn()}
      />,
    );
    expect(html).toContain("team/image");
    expect(html).toContain("Load more");
  });
});

describe("ImageRepoDetail", () => {
  const detail: ImageRepositoryDetailResponse = {
    name: "local/mega2",
    latestTag: "local",
    lastPushedAt: "2026-12-06T14:52:31Z",
    repositorySizeBytes: 51_200_000,
    tagCount: 2,
    items: ["local", "v0.45.5"],
    tags: [
      {
        tag: "local",
        digest: "sha256:2f04c09c8068dd68d343d6333c088997",
        pushedAt: "2026-12-06T14:52:31Z",
        mediaType: "application/vnd.oci.image.index.v1+json",
        artifactType: "Image",
        sizeBytes: 51_200_000,
        platforms: [{ os: "linux", architecture: "arm64", sizeBytes: 51_200_000 }],
      },
      {
        tag: "v0.45.5",
        digest: "sha256:99999999999999999999999999999999",
        pushedAt: "2026-12-05T14:52:31Z",
        mediaType: "application/vnd.oci.image.manifest.v1+json",
        artifactType: "Image",
        sizeBytes: 50_000_000,
        platforms: [{ os: "linux", architecture: "amd64", sizeBytes: 50_000_000 }],
      },
    ],
    total: 2,
    page: 1,
    perPage: 5,
    next: null,
    registryHost: "127.0.0.1:19180",
  };

  it("renders General tab layout matching the repository detail view", () => {
    const html = renderToStaticMarkup(
      <ImageRepoDetail
        repository="local/mega2"
        text={getTranslation("en").workspace.images}
        locale="en"
        activeTab="general"
        onTabChange={vi.fn()}
        onBack={vi.fn()}
        detail={detail}
        tagSearch=""
        onTagSearchChange={vi.fn()}
        tagsPage={1}
        tagsPerPage={10}
        onTagsPageChange={vi.fn()}
        onTagsPerPageChange={vi.fn()}
        isPending={false}
        isFetching={false}
        isError={false}
        serviceDisabled={false}
        onRetry={vi.fn()}
      />,
    );
    expect(html).toContain('aria-label="All repositories"');
    expect(html).toContain("local/mega2");
    expect(html).toContain("Repository size: 48.8 MB");
    expect(html).toContain("Docker commands");
    expect(html).toContain("docker push 127.0.0.1:19180/local/mega2:tagname");
    expect(html).toContain("This repository contains 2 tag(s).");
    expect(html).toContain("linux/arm64");
    expect(html).toContain("See all");
    expect(html).toContain("Repository overview");
    expect(html).toContain("docker pull 127.0.0.1:19180/local/mega2:local");
    expect(html).toContain("sha256:2f04c09c8068");
  });

  it("renders Tags tab with search, digests, pull button, and pagination", () => {
    const html = renderToStaticMarkup(
      <ImageRepoDetail
        repository="local/mega2"
        text={getTranslation("zh-CN").workspace.images}
        locale="zh-CN"
        activeTab="tags"
        onTabChange={vi.fn()}
        onBack={vi.fn()}
        detail={detail}
        tagSearch=""
        onTagSearchChange={vi.fn()}
        tagsPage={1}
        tagsPerPage={10}
        onTagsPageChange={vi.fn()}
        onTagsPerPageChange={vi.fn()}
        isPending={false}
        isFetching={false}
        isError={false}
        serviceDisabled={false}
        onRetry={vi.fn()}
      />,
    );
    expect(html).toContain("搜索标签");
    expect(html).toContain("sha256:2f04c09c8068");
    expect(html).toContain("拉取");
    expect(html).toContain("显示第 1–2 项，共 2 项");
  });
});
