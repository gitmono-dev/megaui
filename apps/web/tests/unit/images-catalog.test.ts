import { afterEach, describe, expect, it, vi } from "vitest";
import "@/lib/adapter/handlers/images";
import { dispatchMegaRequest } from "@/lib/adapter/dispatch";

const request = (segments: string[], params = "") => dispatchMegaRequest({ method: "GET", segments, searchParams: new URLSearchParams(params), headers: new Headers(), body: undefined });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("image registry adapter", () => {
  it("reads a paginated catalog and forwards search", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ repositories: ["team/image"] }), { headers: { link: "next" } }));
    vi.stubGlobal("fetch", fetcher);
    expect(await request(["images"], "q=team")).toEqual({ items: ["team/image"], next: "team/image" });
    expect(String(fetcher.mock.calls[0]![0])).toContain("/v2/_catalog?n=100&q=team");
  });
  it("reads tags and rejects unsafe repository paths", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: "team/image", tags: ["latest"] }))));
    expect(await request(["images", "tags"], "repository=team%2Fimage")).toEqual({ items: ["latest"], next: null });
    await expect(request(["images", "tags"], "repository=..%2Fadmin")).rejects.toThrow();
  });
  it("does not turn registry failures into empty results", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    await expect(request(["images"])).rejects.toThrow();
  });
  it("marks registry as disabled when mega2 returns 404 for /v2/_catalog", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ req_result: false, data: null, err_message: "Operation not supported" }), { status: 404 })));
    expect(await request(["images"])).toEqual({ items: [], next: null, serviceDisabled: true });
  });
  it("distinguishes disabled registry 404 from OCI NAME_UNKNOWN 404 on tags", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ req_result: false, data: null, err_message: "Operation not supported" }), { status: 404 })));
    expect(await request(["images", "tags"], "repository=team%2Fimage")).toEqual({ items: [], next: null, serviceDisabled: true });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ errors: [{ code: "NAME_UNKNOWN", message: "repository name not known" }] }), { status: 404 })));
    await expect(request(["images", "tags"], "repository=team%2Fimage")).rejects.toThrow();
  });
  it("supports a separate registry origin without forwarding session cookies", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    vi.stubEnv("MEGA2_OCI_BASE_URL", "http://127.0.0.1:19181");
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ repositories: [] })));
    vi.stubGlobal("fetch", fetcher);
    await request(["images"]);
    expect(String(fetcher.mock.calls[0]![0])).toContain("http://127.0.0.1:19181/v2/_catalog");
    expect(fetcher.mock.calls[0]![1].headers).toBeUndefined();
  });
  it("loads paginated repository summaries with latest tag, last pushed, size, and public host", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://mega2:8000");
    vi.stubEnv("MEGA2_OCI_PUBLIC_URL", "http://127.0.0.1:19180");
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [
        {
          name: "local/mega2",
          latest_tag: "local",
          last_pushed_at: "2026-12-06T14:52:31Z",
          tag_count: 2,
          repository_size_bytes: 51200000,
        },
      ],
      total: 8,
      page: 1,
      per_page: 5,
    })));
    vi.stubGlobal("fetch", fetcher);
    expect(await request(["images"], "page=1&perPage=5&q=mega2")).toEqual({
      items: ["local/mega2"],
      repositories: [
        {
          name: "local/mega2",
          latestTag: "local",
          lastPushedAt: "2026-12-06T14:52:31Z",
          tagCount: 2,
          repositorySizeBytes: 51200000,
        },
      ],
      total: 8,
      page: 1,
      perPage: 5,
      next: "local/mega2",
      registryHost: "127.0.0.1:19180",
    });
    expect(String(fetcher.mock.calls[0]![0])).toContain("/v2/_mega/repositories?page=1&per_page=5&q=mega2");
  });
  it("falls back to /v2/_catalog when mega2 does not expose /v2/_mega/repositories", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ repositories: ["local/a", "local/b", "local/c"] })));
    vi.stubGlobal("fetch", fetcher);
    expect(await request(["images"], "page=2&perPage=2")).toEqual({
      items: ["local/c"],
      repositories: [{ name: "local/c", latestTag: null, lastPushedAt: null, tagCount: null, repositorySizeBytes: null }],
      total: 3,
      page: 2,
      perPage: 2,
      next: null,
      registryHost: "127.0.0.1:19180",
    });
  });
  it("loads detailed repository metadata and enriched tags when detail=1", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://127.0.0.1:19180");
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      name: "local/redis",
      latest_tag: "8.10.1-alpine3.23",
      last_pushed_at: "2026-12-06T14:50:00Z",
      repository_size_bytes: 38679789,
      tag_count: 1,
      tags: [
        {
          tag: "8.10.1-alpine3.23",
          digest: "sha256:abcdef0123456789",
          pushed_at: "2026-12-06T14:50:00Z",
          media_type: "application/vnd.oci.image.manifest.v1+json",
          artifact_type: "Image",
          size_bytes: 38679789,
          platforms: [{ os: "linux", architecture: "arm64", size_bytes: 38679789 }],
        },
      ],
      tags_total: 1,
      page: 1,
      per_page: 5,
    })));
    vi.stubGlobal("fetch", fetcher);
    expect(await request(["images", "tags"], "repository=local%2Fredis&detail=1&page=1&perPage=5")).toEqual({
      name: "local/redis",
      latestTag: "8.10.1-alpine3.23",
      lastPushedAt: "2026-12-06T14:50:00Z",
      repositorySizeBytes: 38679789,
      tagCount: 1,
      items: ["8.10.1-alpine3.23"],
      tags: [
        {
          tag: "8.10.1-alpine3.23",
          digest: "sha256:abcdef0123456789",
          pushedAt: "2026-12-06T14:50:00Z",
          mediaType: "application/vnd.oci.image.manifest.v1+json",
          artifactType: "Image",
          sizeBytes: 38679789,
          platforms: [{ os: "linux", architecture: "arm64", sizeBytes: 38679789 }],
        },
      ],
      total: 1,
      page: 1,
      perPage: 5,
      next: null,
      registryHost: "127.0.0.1:19180",
    });
    expect(String(fetcher.mock.calls[0]![0])).toContain("/v2/_mega/repository?name=local%2Fredis&page=1&per_page=5");
  });
});
