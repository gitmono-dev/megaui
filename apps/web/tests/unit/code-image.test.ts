import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@megaui/engine", async (importOriginal) => ({
  ...await importOriginal<typeof import("@megaui/engine")>(),
  getMega2CommonResult: vi.fn(),
}));
import { getMega2CommonResult } from "@megaui/engine";
import { getCodeImage, imageContentType } from "@/lib/adapter/code-image";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("repository images", () => {
  it("resolves the file in the requested tree and forwards the session for the blob", async () => {
    const oid = "a".repeat(40);
    vi.mocked(getMega2CommonResult).mockResolvedValue([{ name: "banner.png", content_type: "file", oid }]);
    const fetcher = vi.fn().mockResolvedValue(new Response(new Uint8Array([137,80,78,71,13,10,26,10,1])));
    vi.stubGlobal("fetch", fetcher);
    const result = await getCodeImage("project/docs/banner.png", new Headers({ cookie: "session=test" }), { NODE_ENV: "test", MEGA2_PUBLIC_BASE_URL: "http://mega2", MEGA_CODE_REFS: "refs/heads/main" });
    expect(result.contentType).toBe("image/png");
    expect(getMega2CommonResult).toHaveBeenCalledWith("/api/v1/tree/content-hash", expect.anything(), expect.objectContaining({ searchParams: { path: "/project/docs", refs: "refs/heads/main" } }), expect.anything());
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(`http://mega2/api/v1/file/blob/${oid}`);
    expect((fetcher.mock.calls[0]?.[1].headers as Headers).get("cookie")).toBe("session=test");
  });
  it("rejects traversal and does not identify SVG as a raster image", async () => {
    await expect(getCodeImage("project/../secret.png", new Headers(), { NODE_ENV: "test" })).rejects.toThrow();
    expect(imageContentType(Buffer.from("<svg onload=alert(1)>"))).toBeUndefined();
  });
  it("serves SVG only for SVG paths and rejects document type declarations", async () => {
    vi.mocked(getMega2CommonResult).mockResolvedValue([{ name: "logo.svg", content_type: "file", oid: "b".repeat(40) }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>')).mockResolvedValueOnce(new Response('<!DOCTYPE svg [<!ENTITY x "x">]><svg>&x;</svg>')));
    const env = { NODE_ENV: "test" as const, MEGA2_PUBLIC_BASE_URL: "http://mega2" };
    expect((await getCodeImage("project/logo.svg", new Headers(), env)).contentType).toBe("image/svg+xml");
    await expect(getCodeImage("project/logo.svg", new Headers(), env)).rejects.toThrow();
  });
});
