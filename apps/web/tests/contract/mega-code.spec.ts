/**
 * WA-08 code BFF contract tests (root-entries / code-tree / source-file / readme).
 * Fail-closed against mega2 stub (no fixture fallback).
 */
import { ownedContractFixture } from "../helpers/owned-contract";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { GET } from "../../app/api/mega/[...segments]/route";
import { assertMegaFailureEnvelope, assertMegaSuccessEnvelope } from "../../lib/adapter/envelope";

const fixture = ownedContractFixture();
afterAll(() => fixture.close(), 120_000);

function megaUrl(path: string): string {
  return `http://127.0.0.1:3000/api/mega${path}`;
}

function authedRequest(path: string, cookie: string): Request {
  return new Request(megaUrl(path), { headers: { Cookie: cookie } });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function commonResultOk(data: unknown) {
  return { req_result: true, data, err_message: "" };
}

interface StubServerHandle {
  baseUrl: string;
  close: () => Promise<void>;
}

function startStubServer(
  respond: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<StubServerHandle> {
  return new Promise((resolvePromise) => {
    const server: Server = createServer((req, res) => respond(req, res));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolvePromise({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

let cookie = "";
let stub: StubServerHandle | undefined;
let previousMega2Url: string | undefined;

beforeAll(async () => {
    await fixture.start();

  cookie = await fixture.mint();
}, 180_000);

afterEach(async () => {
  await stub?.close();
  stub = undefined;
  if (previousMega2Url === undefined) {
    delete process.env.MEGA2_PUBLIC_BASE_URL;
  } else {
    process.env.MEGA2_PUBLIC_BASE_URL = previousMega2Url;
  }
  previousMega2Url = undefined;
});

function pinMega2(url: string): void {
  previousMega2Url = process.env.MEGA2_PUBLIC_BASE_URL;
  process.env.MEGA2_PUBLIC_BASE_URL = url;
}

describe("WA-08 mega code BFF", () => {
  it("GET /api/mega/root-entries maps mega2 commit-info", async () => {
    stub = await startStubServer((_req, res) =>
      sendJson(
        res,
        200,
        commonResultOk([
          {
            commit_id: "c1",
            name: "readme.md",
            content_type: "file",
            commit_message: "docs",
            date: "1735689600",
          },
          {
            commit_id: "c1",
            name: "packages",
            content_type: "directory",
            commit_message: "init",
            date: "1735689600",
          },
        ]),
      ),
    );
    pinMega2(stub.baseUrl);

    const response = await GET(authedRequest("/root-entries", cookie), {
      params: Promise.resolve({ segments: ["root-entries"] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    assertMegaSuccessEnvelope(body);
    const names = (body.data as Array<{ name: string }>).map((row) => row.name);
    expect(names).toEqual(["packages", "readme.md"]);
  });

  it("loads commit history, dated directory entries and recent tags", async () => {
    const date = "2025-01-01T00:00:00.000Z";
    const sha = "a".repeat(40);
    stub = await startStubServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/api/v1/commits/history" && req.method === "POST") {
        return sendJson(res, 200, commonResultOk({ total: 2, items: [
          { sha, short_message: "Latest", author: "Ada", date: "1735689600" },
          { sha: "b".repeat(40), short_message: "Initial", author: "Ada", date: "0" },
        ] }));
      }
      if (url.pathname === "/api/v1/tags/list") {
        const older = { name: "old", created_at: "2024-01-01T00:00:00Z" };
        if (url.searchParams.get("per_page") === "100") {
          return sendJson(res, 200, commonResultOk({ total: 101, items: Array(100).fill(older) }));
        }
        return sendJson(res, 200, commonResultOk({ total: 101, items: [
          { name: "old", created_at: "2024-01-01T00:00:00Z" },
          { name: "recent", created_at: date },
          { name: "recent", created_at: date },
        ] }));
      }
      if (url.pathname === "/api/v1/tree/commit-info" && url.searchParams.get("path") === "/project") {
        return sendJson(res, 200, commonResultOk([
          { name: "src", content_type: "directory", commit_id: sha, date: "1735689600", commit_message: "Latest" },
        ]));
      }
      sendJson(res, 404, {});
    });
    pinMega2(stub.baseUrl);
    async function read(segment: string, query = "") {
      const response = await GET(authedRequest("/" + segment + query, cookie), {
        params: Promise.resolve({ segments: [segment] }),
      });
      expect(response.status).toBe(200);
      return (await response.json()).data;
    }
    expect(await read("code-history")).toEqual({ total: 2, items: [
      { sha, message: "Latest", author: "Ada", date },
      { sha: "b".repeat(40), message: "Initial", author: "Ada", date: null },
    ] });
    expect(await read("code-changes", "?path=project")).toEqual([{ name: "src", lastCommitMessage: "Latest", updatedAt: date }]);
    expect(await read("code-tags")).toEqual([{ name: "recent", date }, { name: "old", date: "2024-01-01T00:00:00.000Z" }]);
  });

  it("attributes landed commits to the CL submitter and keeps the Git identity on paged diffs", async () => {
    const sha = "d".repeat(40);
    const parent = "c".repeat(40);
    const commit = {
      sha, short_message: "cl merge generated commit", author: "mega", committer: "mega", parents: [parent],
      change_list: { link: "CODEPR01", title: "Add sources", author: "Submitter" },
    };
    stub = await startStubServer((req, res) => {
      if (req.url === "/api/v1/commits/history") {
        return sendJson(res, 200, commonResultOk({ total: 2, items: [commit,
          { sha: parent, author: "mega", short_message: "Init Mega Directory", parents: [] },
        ] }));
      }
      if (req.url === "/api/v1/commits/" + sha + "/files-changed?path=%2F") {
        let body = "";
        req.on("data", chunk => { body += chunk; });
        req.on("end", () => {
          const pagination = JSON.parse(body);
          if (pagination.page !== 2 || pagination.per_page !== 5) return sendJson(res, 400, {});
          sendJson(res, 200, commonResultOk({ commit, page: { total: 6, items: [{ path: "src/lib.rs", data: "+body" }] } }));
        });
        return;
      }
      sendJson(res, 404, {});
    });
    pinMega2(stub.baseUrl);
    const history = await GET(authedRequest("/code-history?page=1", cookie), { params: Promise.resolve({ segments: ["code-history"] }) });
    expect((await history.json()).data.items).toMatchObject([
      { sha, author: "Submitter", message: "Add sources" },
      { sha: parent, author: "" },
    ]);
    const detail = await GET(authedRequest("/code-history/" + sha + "?page=2", cookie), {
      params: Promise.resolve({ segments: ["code-history", sha] }),
    });
    expect((await detail.json()).data).toMatchObject({
      sha, gitAuthor: "mega", author: "Submitter", parents: [parent], total: 6,
      changeList: { publicId: expect.any(String) }, files: [{ path: "src/lib.rs", data: "+body" }],
    });
    const invalid = await GET(authedRequest("/code-history/invalid", cookie), {
      params: Promise.resolve({ segments: ["code-history", "invalid"] }),
    });
    expect(invalid.status).toBe(400);
  });

  it("GET /api/mega/code-tree returns tree nodes", async () => {
    stub = await startStubServer((_req, res) =>
      sendJson(
        res,
        200,
        commonResultOk({
          file_tree: {},
          tree_items: [
            { name: "a.ts", path: "/a.ts", content_type: "file" },
            { name: "lib", path: "/lib", content_type: "directory" },
          ],
        }),
      ),
    );
    pinMega2(stub.baseUrl);

    const response = await GET(authedRequest("/code-tree", cookie), {
      params: Promise.resolve({ segments: ["code-tree"] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    assertMegaSuccessEnvelope(body);
    expect(Array.isArray(body.data)).toBe(true);
    expect((body.data as unknown[]).length).toBe(2);
  });

  it("GET /api/mega/source-file returns blob view", async () => {
    stub = await startStubServer((_req, res) =>
      sendJson(res, 200, commonResultOk("export const x = 1;\n")),
    );
    pinMega2(stub.baseUrl);

    const response = await GET(authedRequest("/source-file?path=src/x.ts", cookie), {
      params: Promise.resolve({ segments: ["source-file"] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    assertMegaSuccessEnvelope(body);
    const file = body.data as { path: string; content: string; lines: number };
    expect(file.path).toBe("src/x.ts");
    expect(file.content).toContain("export const x");
    expect(file.lines).toBeGreaterThan(0);
  });

  it("GET /api/mega/readme returns prose blocks from markdown blob", async () => {
    stub = await startStubServer((_req, res) =>
      sendJson(res, 200, commonResultOk("# Hello\n\nWorld\n")),
    );
    pinMega2(stub.baseUrl);

    const response = await GET(authedRequest("/readme?path=README.md", cookie), {
      params: Promise.resolve({ segments: ["readme"] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    assertMegaSuccessEnvelope(body);
    const blocks = body.data as Array<{ type: string; text?: string }>;
    expect(blocks.some((block) => block.type === "heading" && block.text === "Hello")).toBe(true);
  });

  it("root-entries fails closed when mega2 is unreachable", async () => {
    pinMega2("http://127.0.0.1:1");
    const response = await GET(authedRequest("/root-entries", cookie), {
      params: Promise.resolve({ segments: ["root-entries"] }),
    });
    expect(response.status).toBeGreaterThanOrEqual(500);
    assertMegaFailureEnvelope(await response.json());
  });

  it("source-file without path is a client error", async () => {
    pinMega2("http://127.0.0.1:1");
    const response = await GET(authedRequest("/source-file", cookie), {
      params: Promise.resolve({ segments: ["source-file"] }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    assertMegaFailureEnvelope(await response.json());
  });
});
