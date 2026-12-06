import { describe, expect, it } from "vitest";

import { parseRoomName } from "./rooms";

describe("parseRoomName (CS-01 + RT-02 + BOT-10)", () => {
  it("parses container:doc:{id} as botWriteEpoch 1", () => {
    expect(parseRoomName("container:doc:abc-123")).toEqual({
      kind: "container",
      containerType: "doc",
      containerId: "abc-123",
      botWriteEpoch: 1,
      documentName: "container:doc:abc-123",
    });
  });

  it("parses epoch-suffixed container:doc:{id}:e{N} (N >= 2) with stripped containerId", () => {
    expect(parseRoomName("container:doc:abc-123:e2")).toEqual({
      kind: "container",
      containerType: "doc",
      containerId: "abc-123",
      botWriteEpoch: 2,
      documentName: "container:doc:abc-123:e2",
    });
    expect(parseRoomName("container:doc:abc-123:e15")).toEqual({
      kind: "container",
      containerType: "doc",
      containerId: "abc-123",
      botWriteEpoch: 15,
      documentName: "container:doc:abc-123:e15",
    });
  });

  it("rejects :e0, :e1, negative, leading-zero, non-numeric, and extra colons", () => {
    expect(parseRoomName("container:doc:abc-123:e0")).toBeNull();
    expect(parseRoomName("container:doc:abc-123:e1")).toBeNull();
    expect(parseRoomName("container:doc:abc-123:e-2")).toBeNull();
    expect(parseRoomName("container:doc:abc-123:e02")).toBeNull();
    expect(parseRoomName("container:doc:abc-123:exyz")).toBeNull();
    expect(parseRoomName("container:doc:abc-123:v2")).toBeNull();
    expect(parseRoomName("container:doc:abc-123:e2:extra")).toBeNull();
    expect(parseRoomName("container:doc:abc:123")).toBeNull();
  });

  it("parses collection:channel:{id}", () => {
    expect(parseRoomName("collection:channel:abc")).toEqual({
      kind: "collection",
      collectionType: "channel",
      collectionId: "abc",
      documentName: "collection:channel:abc",
    });
  });

  it("rejects inbox/doc collection, container:channel, and unknown patterns", () => {
    expect(parseRoomName("collection:inbox:user-1")).toBeNull();
    expect(parseRoomName("collection:doc:abc")).toBeNull();
    expect(parseRoomName("collection:channel:abc:e2")).toBeNull();
    expect(parseRoomName("container:channel:abc")).toBeNull();
    expect(parseRoomName("")).toBeNull();
    expect(parseRoomName("container:doc:")).toBeNull();
    expect(parseRoomName("collection:channel:")).toBeNull();
  });
});
