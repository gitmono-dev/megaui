// A non-2xx 409 from Mega2 surfaces as `MegaConflictError` (not `MegaInternalError`),
// with the CommonResult `err_message` as its message when the body is one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MegaBadRequestError,
  MegaConflictError,
  MegaInternalError,
  MegaNotFoundError,
} from "@megaui/engine";
import { z } from "zod";

import {
  deleteCommonResultVoid,
  getCommonResultJson,
  postCommonResultJson,
  postCommonResultVoid,
  putCommonResultJson,
} from "@/lib/adapter/mega2/write-client";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://mega2.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function reply(status: number, body: string): void {
  fetchMock.mockResolvedValue(new Response(body, { status }));
}

const conflictEnvelope = JSON.stringify({ req_result: false, data: null, err_message: "token already exists" });

describe("mega2 write client HTTP 409", () => {
  it.each([
    ["POST void", () => postCommonResultVoid("/api/v1/x", {})],
    ["POST json", () => postCommonResultJson("/api/v1/x", {}, z.unknown())],
    ["PUT json", () => putCommonResultJson("/api/v1/x", {}, z.unknown())],
    ["DELETE void", () => deleteCommonResultVoid("/api/v1/x")],
    ["GET json", () => getCommonResultJson("/api/v1/x", z.unknown())],
  ])("%s maps a 409 CommonResult body to MegaConflictError with its err_message", async (_name, call) => {
    reply(409, conflictEnvelope);
    const error = await call().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MegaConflictError);
    expect(error).not.toBeInstanceOf(MegaInternalError);
    expect((error as MegaConflictError).message).toBe("token already exists");
  });

  it("maps a 409 with a plain-text body to MegaConflictError carrying that text", async () => {
    reply(409, "conflict: ssh key in use");
    const error = await postCommonResultVoid("/api/v1/x", {}).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MegaConflictError);
    expect((error as MegaConflictError).message).toBe("conflict: ssh key in use");
  });

  it("maps a 409 with an empty body to MegaConflictError with a path-bearing message", async () => {
    reply(409, "");
    const error = await deleteCommonResultVoid("/api/v1/user/ssh/7").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MegaConflictError);
    expect((error as MegaConflictError).message).toContain("/api/v1/user/ssh/7");
    expect((error as MegaConflictError).message).toContain("409");
  });

  it("keeps the other status mappings unchanged", async () => {
    reply(500, "boom");
    await expect(postCommonResultVoid("/api/v1/x", {})).rejects.toBeInstanceOf(MegaInternalError);
    reply(400, "bad");
    await expect(postCommonResultVoid("/api/v1/x", {})).rejects.toBeInstanceOf(MegaBadRequestError);
    reply(422, "bad");
    await expect(postCommonResultVoid("/api/v1/x", {})).rejects.toBeInstanceOf(MegaBadRequestError);
    reply(404, "missing");
    await expect(postCommonResultVoid("/api/v1/x", {})).rejects.toBeInstanceOf(MegaNotFoundError);
  });
});
