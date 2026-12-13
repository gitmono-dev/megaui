// @vitest-environment happy-dom
// BOT-44: Unit tests asserting DocDetailPage version restore sends expectedBotWriteEpoch and handles 409 conflict with toast + doc query refresh.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc } from "@megaui/core";
import { MegaApiError } from "@megaui/ui/query";

const megaGetMock = vi.fn();
const megaPostMock = vi.fn();
const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => ({ docId: "doc-44" }),
  usePathname: () => "/en/workspace/docs/doc-44",
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("v=1"),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@megaui/ui/query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@megaui/ui/query")>();
  return {
    ...actual,
    megaGet: (...args: unknown[]) => megaGetMock(...args),
    megaPost: (...args: unknown[]) => megaPostMock(...args),
  };
});

vi.mock("@megaui/ui/content/reader", () => ({
  BlockSidePanel: () => null,
  DocReferenceBadges: () => null,
  useBlockDeepLinkHighlight: () => {},
  MegaContentReader: ({ stateJSON }: { stateJSON: string }) => (
    <div data-testid="reader">{stateJSON}</div>
  ),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u-alice", name: "Alice" } } }),
  },
}));

vi.mock("@/hooks/use-translation", async () => {
  const { getTranslation } = await import("@megaui/i18n");
  return {
    useTranslation: () => ({
      lang: "en",
      t: getTranslation("en"),
    }),
  };
});

vi.mock("@/app/[lang]/workspace/docs/components/doc-writer", () => ({
  canMountDocWriter: () => false,
  DocWriter: () => null,
}));

vi.mock("@/app/[lang]/workspace/docs/components/doc-meta-sidebar", () => ({
  DocMetaSidebar: () => null,
}));

vi.mock("@/app/[lang]/workspace/docs/components/doc-comments", () => ({
  DocComments: () => null,
}));

vi.mock("@/app/[lang]/workspace/docs/components/doc-references", () => ({
  DocReferences: () => null,
}));

vi.mock("@/app/[lang]/workspace/docs/components/doc-toc", () => ({
  DocToc: () => null,
}));

vi.mock("@/app/[lang]/workspace/docs/components/doc-share-dialog", () => ({
  DocShareDialog: () => null,
}));

import DocDetailPage from "@/app/[lang]/workspace/docs/[docId]/page";

const SNAPSHOT_BODY = JSON.stringify({
  root: {
    type: "root",
    version: 1,
    children: [
      {
        type: "mega-block",
        blockId: "rest44blk001",
        variant: "text",
        version: 1,
        children: [{ type: "text", text: "v1 snapshot text", version: 1 }],
      },
    ],
  },
});

function makeDoc(botWriteEpoch: number): Doc {
  return {
    id: "doc-44",
    title: "Restore Epoch Doc",
    body: SNAPSHOT_BODY,
    excerpt: "",
    author: { id: "u-alice", username: "alice", displayName: "Alice", avatarInitials: "AL" },
    collaborators: [],
    tags: [],
    linkedCLs: [],
    linkedIssues: [],
    versions: [
      {
        id: "ver-1",
        version: 1,
        author: { id: "u-alice", username: "alice", displayName: "Alice", avatarInitials: "AL" },
        createdAt: "2026-12-06T00:00:00.000Z",
        summary: "v1",
        body: SNAPSHOT_BODY,
      },
    ],
    starred: false,
    preview: [],
    status: "draft",
    canEdit: true,
    viewCount: 0,
    commentCount: 0,
    botWriteEpoch,
    bodyRevision: 3,
    createdAt: "2026-12-06T00:00:00.000Z",
    updatedAt: "2026-12-06T00:00:00.000Z",
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe("BOT-44 DocDetailPage version restore expectedBotWriteEpoch & 409 refresh", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    megaGetMock.mockReset();
    megaPostMock.mockReset();
    replaceMock.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
  });

  it("sends expectedBotWriteEpoch on restore and handles 409 conflict with conflict toast + doc query refetch", async () => {
    let docGetCalls = 0;
    megaGetMock.mockImplementation((path: unknown) => {
      if (Array.isArray(path) && path[0] === "docs" && path[1] === "doc-44" && path.length === 2) {
        docGetCalls += 1;
        return Promise.resolve(makeDoc(docGetCalls === 1 ? 3 : 4));
      }
      return Promise.resolve([]);
    });

    // First restore attempt hits 409 conflict (e.g. bot bumped epoch to 4)
    megaPostMock.mockImplementation((path: unknown) => {
      if (Array.isArray(path) && path[2] === "view") {
        return Promise.resolve(makeDoc(3));
      }
      if (Array.isArray(path) && path[2] === "save") {
        if (megaPostMock.mock.calls.filter((c) => Array.isArray(c[0]) && c[0][2] === "save").length === 1) {
          return Promise.reject(new MegaApiError(409, "MEGA_CONFLICT", "epoch mismatch"));
        }
        return Promise.resolve(makeDoc(4));
      }
      return Promise.resolve({});
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root!.render(
        <QueryClientProvider client={qc}>
          <DocDetailPage />
        </QueryClientProvider>,
      );
    });
    await flush();

    const restoreBtn = container!.querySelector<HTMLButtonElement>('[data-mega-docs="restore"]');
    expect(restoreBtn).not.toBeNull();
    for (const action of ["rename-entry", "rename-form", "delete-entry", "publication"]) {
      expect(container!.querySelector(`[data-mega-docs="${action}"]`)).toBeNull();
    }
    expect(docGetCalls).toBe(1);

    // Click restore -> sends expectedBotWriteEpoch: 3, gets 409, shows conflict toast & triggers doc refetch!
    await act(async () => {
      restoreBtn!.click();
    });
    await flush();

    const saveCalls = megaPostMock.mock.calls.filter((c) => Array.isArray(c[0]) && c[0][2] === "save");
    expect(saveCalls).toHaveLength(1);
    expect(saveCalls[0]).toEqual([
      ["docs", "doc-44", "save"],
      {
        body: SNAPSHOT_BODY,
        summary: "Restored v1",
        expectedBotWriteEpoch: 3,
        restoreVersion: 1,
        expectedBodyRevision: 3,
      },
    ]);

    const toast = container!.querySelector('[data-mega-docs="toast"]');
    expect(toast).not.toBeNull();
    expect(toast?.getAttribute("data-mega-toast")).toBe("error");
    expect(toast?.textContent?.length).toBeGreaterThan(0);
    // Query invalidation triggered refetch -> docGetCalls incremented to 2 (epoch=4)
    expect(docGetCalls).toBeGreaterThanOrEqual(2);

    // Second click now sends refreshed expectedBotWriteEpoch: 4 and succeeds
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[data-mega-docs="restore"]')!.click();
    });
    await flush();

    const saveCalls2 = megaPostMock.mock.calls.filter((c) => Array.isArray(c[0]) && c[0][2] === "save");
    expect(saveCalls2).toHaveLength(2);
    expect(saveCalls2[1]?.[1]).toMatchObject({ expectedBotWriteEpoch: 4 });
    expect(replaceMock).toHaveBeenCalledWith("/en/workspace/docs/doc-44");
  });
});
