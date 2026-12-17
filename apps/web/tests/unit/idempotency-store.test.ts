import { describe, expect, it } from "vitest";
import {
  deliveryIdFor, fingerprintInternalEmailBody, MemoryIdempotencyStore, replay, retryHorizonHours,
} from "@/lib/internal/idempotency-store";

describe("internal email idempotency", () => {
  it("requires whole retry hours above one day within PostgreSQL integer range", () => {
    expect(retryHorizonHours("25")).toBe(25);
    expect(retryHorizonHours("240")).toBe(240);
    for (const bad of ["", " ", "24", "0", "25.5", "2e2", "-100", "NaN", "2147483648"]) {
      expect(() => retryHorizonHours(bad)).toThrow();
    }
  });

  it("derives the pinned UUIDv5 from the exact key", () => {
    expect(deliveryIdFor("fixture-1")).toBe("bbdb521c-fada-5ecd-9ead-c1402cef3f94");
    expect(deliveryIdFor("fixture-2")).not.toBe(deliveryIdFor("fixture-1"));
  });

  it("binds event, recipient, locale and payload", () => {
    const body = {
      event_type: "issue.comment.created",
      recipient: { username: "alice", email: "alice@example.invalid" },
      locale: "en",
      payload: { issueTitle: "Issue" },
    };
    const expected = fingerprintInternalEmailBody(body);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    for (const change of [
      { event_type: "issue.opened" }, { locale: "zh" },
      { recipient: { ...body.recipient, username: "bob" } },
      { recipient: { ...body.recipient, email: "other@example.invalid" } },
      { payload: { issueTitle: "Changed" } },
    ]) {
      expect(fingerprintInternalEmailBody({ ...body, ...change })).not.toBe(expected);
    }
  });

  it("prioritizes conflicts over all state transitions", () => {
    for (const state of ["in_progress", "succeeded", "failed", "blocked_reconciliation"] as const) {
      for (const expired of [false, true]) {
        expect(replay({
          state, expired, fingerprint: "a", owner: null, provider: "test", submitted: null, resendExpired: false,
        }, "b")).toEqual({ kind: "conflict" });
      }
    }
  });

  it("requires the current owner and in-progress state for completion", async () => {
    const store = new MemoryIdempotencyStore();
    const first = await store.reserve("key", "a", "test");
    if (first.kind !== "claimed") throw new Error("expected claim");
    expect(await store.reserve("key", "a", "test")).toEqual({ kind: "awaiting" });
    expect(await store.finish("key", first.owner, "failed")).toBe(true);
    expect(await store.finish("key", first.owner, "succeeded")).toBe(false);
    const next = await store.reserve("key", "a", "test");
    if (next.kind !== "claimed") throw new Error("expected takeover");
    expect(await store.finish("key", first.owner, "failed")).toBe(false);
    expect(await store.finish("key", next.owner, "succeeded")).toBe(true);
    expect(await store.reserve("key", "a", "smtp")).toEqual({ kind: "duplicate" });
  });

  it("blocks a failed attempt across provider changes", async () => {
    const store = new MemoryIdempotencyStore();
    const first = await store.reserve("key", "a", "test");
    if (first.kind !== "claimed") throw new Error("expected claim");
    await store.finish("key", first.owner, "failed");
    expect(await store.reserve("key", "a", "smtp")).toEqual({ kind: "blocked" });
    expect(await store.reserve("key", "a", "test")).toEqual({ kind: "blocked" });
  });

  it("binds dispatch to a live owner and keeps the original submission on takeover", async () => {
    const store = new MemoryIdempotencyStore();
    const first = await store.reserve("k", "body", "resend");
    if (first.kind !== "claimed") throw new Error("expected a claim");
    expect(await store.markSubmitted("k", first.owner, "other", "resend")).toBe(false);
    expect(await store.markSubmitted("k", first.owner, "body", "smtp")).toBe(false);
    expect(await store.markSubmitted("k", first.owner, "body", "resend")).toBe(true);
    const row = await store.get("k");
    if (!row?.submitted) throw new Error("expected a submission");
    row.submitted = "2026-12-10T00:00:00Z";
    row.expired = true;
    expect(await store.markSubmitted("k", first.owner, "body", "resend")).toBe(false);
    const next = await store.reserve("k", "body", "resend");
    if (next.kind !== "claimed") throw new Error("expected takeover");
    expect(await store.markSubmitted("k", first.owner, "body", "resend")).toBe(false);
    expect(await store.finish("k", first.owner, "succeeded")).toBe(false);
    expect(await store.markSubmitted("k", next.owner, "body", "resend")).toBe(true);
    expect(await store.get("k")).toMatchObject({
      owner: next.owner, state: "in_progress", submitted: "2026-12-10T00:00:00Z",
    });
  });
});
