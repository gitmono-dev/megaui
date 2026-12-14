// @vitest-environment happy-dom
// BOT-41: Unit tests for DocWriter epoch-scoped rooms, queued save baseline, 409/epoch-stale conflict handling, displaced draft isolation, and stale IDB deletion.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc } from "@megaui/core";
import { MegaApiError } from "@megaui/ui/query";

const megaPostMock = vi.fn();
const megaGetMock = vi.fn();
let capturedEditorProps: {
  collab?: {
    documentName?: string;
    initialEditorStateJSON?: string;
    onConnectionStatus?: (status: string) => void;
  };
  initialStateJSON?: string;
  onAutoSave?: (body: string) => void;
  registerStateReader?: (fn: () => string) => void;
} = {};

vi.mock("next/dynamic", () => ({
  default: () => {
    const MockEditor = (props: typeof capturedEditorProps & { children?: React.ReactNode }) => {
      capturedEditorProps = props;
      props.registerStateReader?.(() => props.initialStateJSON ?? "");
      return (
        <div
          data-testid="mock-editor"
          data-initial={props.initialStateJSON}
          data-room={props.collab?.documentName ?? ""}
        />
      );
    };
    return MockEditor;
  },
}));

vi.mock("@megaui/ui/query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@megaui/ui/query")>();
  return {
    ...actual,
    megaPost: (...args: unknown[]) => megaPostMock(...args),
    megaGet: (...args: unknown[]) => megaGetMock(...args),
  };
});

vi.mock("@megaui/ui/content/editor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@megaui/ui/content/editor")>();
  return {
    ...actual,
    resolveCollabPublicUrl: () => "ws://127.0.0.1:7002",
    DocumentEmptyStatePlugin: () => null,
    EditorMirrorPlugin: () => null,
  };
});

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u-alice", name: "Alice" } } }),
  },
}));

vi.mock("@/app/[lang]/workspace/docs/components/doc-roam-shortcuts", () => ({
  DocRoamShortcuts: () => null,
}));

import { DocWriter, type DocWriterChrome } from "@/app/[lang]/workspace/docs/components/doc-writer";

const LABELS = {
  autoSaveHint: "Auto-save",
  collabConnecting: "Connecting",
  collabLive: "Live",
  collabOffline: "Offline",
  collabReadonly: "Read-only",
  placeholder: "Write...",
  saved: "Saved",
  saving: "Saving",
};

function makeDoc(overrides: Partial<Doc> = {}): Doc {
  return {
    id: "doc-41",
    title: "Epoch Doc",
    body: JSON.stringify({ root: { type: "root", version: 1, children: [] } }),
    excerpt: "",
    author: { id: "u-alice", username: "alice", displayName: "Alice", avatarInitials: "AL" },
    collaborators: [],
    tags: [],
    linkedCLs: [],
    linkedIssues: [],
    versions: [],
    starred: false,
    preview: [],
    canEdit: true,
    viewCount: 0,
    commentCount: 0,
    botWriteEpoch: 1,
    bodyRevision: 1,
    createdAt: "2026-12-06T00:00:00.000Z",
    updatedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
}

describe("BOT-41 DocWriter epoch-scoped room, save queue baseline, and displaced draft isolation", () => {
  const deleteDatabaseSpy = vi.fn();
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    megaPostMock.mockReset();
    megaGetMock.mockReset();
    deleteDatabaseSpy.mockReset();
    capturedEditorProps = {};
    megaGetMock.mockImplementation((path: unknown) => {
      if (Array.isArray(path) && path[0] === "collab") {
        return Promise.resolve({ token: "tok-1", userId: "u-alice", expiresAtMs: Date.now() + 60_000 });
      }
      return Promise.resolve({ username: "alice" });
    });
    vi.stubGlobal("indexedDB", { deleteDatabase: deleteDatabaseSpy });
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
    vi.unstubAllGlobals();
  });

  it("uses buildDocContainerRoomName(docId, epoch), sends stable expectedBotWriteEpoch across queued saves, handles 409 & epoch-stale, isolates displaced draft on epoch advance, and deletes stale IDB", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const toasts: Array<{ tone: string; message: string }> = [];
    const chromeBox: { current: DocWriterChrome | null } = { current: null };

    let resolveFirstSave!: (doc: Doc) => void;
    megaPostMock
      .mockImplementationOnce(
        () =>
          new Promise<Doc>((resolve) => {
            resolveFirstSave = resolve;
          }),
      )
      .mockResolvedValueOnce(makeDoc({ botWriteEpoch: 1, bodyRevision: 3, body: '{"v":2}' }));

    const renderWithDoc = async (doc: Doc) => {
      await act(async () => {
        root!.render(
          <QueryClientProvider client={qc}>
            <DocWriter
              doc={doc}
              conflictMessage="Document changed by bot — refresh"
              forbiddenError="Forbidden"
              genericError="Error"
              labels={LABELS}
              onChromeChange={(c) => {
                chromeBox.current = c;
              }}
              onToast={(t) => toasts.push(t)}
            />
          </QueryClientProvider>,
        );
      });
      await flushMicrotasks();
    };

    const docE1 = makeDoc({ botWriteEpoch: 1, bodyRevision: 1, body: '{"v":0}' });
    await renderWithDoc(docE1);

    const editorEl = () => container!.querySelector('[data-testid="mock-editor"]');
    expect(editorEl()?.getAttribute("data-room")).toBe("container:doc:doc-41");

    // Simulate connected collab session
    await act(async () => {
      capturedEditorProps.collab?.onConnectionStatus?.("connected");
    });

    // 1. Rapid consecutive edits queue behind in-flight save and BOTH send expectedBotWriteEpoch: 1 (zero self-collision 409)
    await act(async () => {
      capturedEditorProps.onAutoSave?.('{"v":1}');
      capturedEditorProps.onAutoSave?.('{"v":2}');
    });

    expect(megaPostMock).toHaveBeenCalledTimes(1);
    expect(megaPostMock).toHaveBeenNthCalledWith(1, ["docs", "doc-41", "save"], {
      body: '{"v":1}',
      expectedBotWriteEpoch: 1,
      editedBlocks: [],
    });

    await act(async () => {
      resolveFirstSave(makeDoc({ botWriteEpoch: 1, bodyRevision: 2, body: '{"v":1}' }));
    });
    await flushMicrotasks();

    expect(megaPostMock).toHaveBeenCalledTimes(2);
    expect(megaPostMock).toHaveBeenNthCalledWith(2, ["docs", "doc-41", "save"], {
      body: '{"v":2}',
      expectedBotWriteEpoch: 1,
      editedBlocks: [],
    });

    // 2. REST 409 conflict enters conflict state and preserves unsaved draft
    megaPostMock.mockRejectedValueOnce(new MegaApiError(409, "MEGA_CONFLICT", "epoch mismatch"));
    await act(async () => {
      capturedEditorProps.onAutoSave?.('{"draft":"unsaved-human-work"}');
    });
    await flushMicrotasks();

    expect(chromeBox.current?.saveState).toBe("conflict");
    expect(toasts.some((t) => t.message === "Document changed by bot — refresh")).toBe(true);

    // 3. Reload into higher botWriteEpoch = 2 -> new room container:doc:doc-41:e2 initializes STRICTLY from server doc.body,
    // moves unsaved draft into read-only recovery banner, and deletes stale epoch-1 IndexedDB
    const docE2 = makeDoc({
      botWriteEpoch: 2,
      bodyRevision: 4,
      body: '{"server":"bot-authoritative-body"}',
    });
    await renderWithDoc(docE2);

    expect(editorEl()?.getAttribute("data-room")).toBe("container:doc:doc-41:e2");
    expect(editorEl()?.getAttribute("data-initial")).toBe('{"server":"bot-authoritative-body"}');

    const recoveryTextarea = container!.querySelector<HTMLTextAreaElement>(
      '[data-mega-docs="displaced-draft-content"]',
    );
    expect(recoveryTextarea).not.toBeNull();
    expect(recoveryTextarea?.readOnly).toBe(true);
    expect(recoveryTextarea?.value).toBe('{"draft":"unsaved-human-work"}');
    expect(deleteDatabaseSpy).toHaveBeenCalledWith("container:doc:doc-41");

    // Dismissing banner removes it cleanly
    const dismissBtn = container!.querySelector<HTMLButtonElement>(
      '[data-mega-docs="displaced-draft-dismiss"]',
    );
    await act(async () => {
      dismissBtn!.click();
    });
    expect(container!.querySelector('[data-mega-docs="displaced-draft-banner"]')).toBeNull();

    // 4. Receiving collab "epoch-stale" transitions to conflict state
    await act(async () => {
      capturedEditorProps.collab?.onConnectionStatus?.("epoch-stale");
    });
    await flushMicrotasks();
    expect(chromeBox.current?.saveState).toBe("conflict");
  });
});
