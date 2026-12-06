// @vitest-environment happy-dom
// BOT-43: Unit tests asserting useDocPresenceRoom subscribes to epoch-scoped room names via @megaui/core buildDocContainerRoomName.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createdRooms: string[] = [];
const destroyedRooms: string[] = [];

vi.mock("@hocuspocus/provider", () => {
  class MockWebsocket {
    shouldConnect = false;
    on = vi.fn();
    off = vi.fn();
    connect = vi.fn();
    disconnect = vi.fn();
    destroy = vi.fn();
    cancelWebsocketRetry = vi.fn();
  }
  class MockProvider {
    readonly name: string;
    awareness = {
      clientID: 1,
      getStates: () => new Map(),
      setLocalStateField: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
    };
    constructor(opts: { name: string }) {
      this.name = opts.name;
      createdRooms.push(opts.name);
    }
    attach = vi.fn();
    on = vi.fn();
    off = vi.fn();
    destroy = vi.fn(() => {
      destroyedRooms.push(this.name);
    });
  }
  return {
    HocuspocusProvider: MockProvider,
    HocuspocusProviderWebsocket: MockWebsocket,
  };
});

import { useDocPresenceRoom } from "./use-doc-presence";

function PresenceHarness({ docId, botWriteEpoch }: { docId: string; botWriteEpoch?: number }) {
  useDocPresenceRoom({ docId, token: "tok-presence", enabled: true, botWriteEpoch });
  return <div data-testid="presence-harness" />;
}

describe("BOT-43 useDocPresenceRoom epoch-scoped room subscription", () => {
  const prevCollabUrl = process.env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL;
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    process.env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL = "ws://127.0.0.1:7002";
    createdRooms.length = 0;
    destroyedRooms.length = 0;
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
    if (prevCollabUrl === undefined) {
      delete process.env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL;
    } else {
      process.env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL = prevCollabUrl;
    }
  });

  it("subscribes to container:doc:{id} at epoch 1 and recreates subscription for container:doc:{id}:e3 at epoch 3", async () => {
    await act(async () => {
      root!.render(<PresenceHarness docId="doc-pres" botWriteEpoch={1} />);
    });
    expect(createdRooms).toEqual(["container:doc:doc-pres"]);
    expect(destroyedRooms).toEqual([]);

    await act(async () => {
      root!.render(<PresenceHarness docId="doc-pres" botWriteEpoch={3} />);
    });
    expect(destroyedRooms).toEqual(["container:doc:doc-pres"]);
    expect(createdRooms).toEqual(["container:doc:doc-pres", "container:doc:doc-pres:e3"]);
  });
});
