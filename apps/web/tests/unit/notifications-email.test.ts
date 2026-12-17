import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startEmailReconciliation, stopEmailReconciliation } from "@/lib/internal/idempotency-store";
import * as mail from "@megaui/email";
import { POST } from "@/app/api/internal/notifications/email/route";
import { resolveAuthMailRuntime } from "@/lib/email-runtime";
import {
  MemoryIdempotencyStore,
  setInternalEmailIdempotencyStoreForTests,
  setInternalEmailSenderForTests,
} from "@/lib/internal/notifications-email";

const query = vi.hoisted(() => vi.fn());
vi.mock("@megaui/database", async original => ({
  ...await original<typeof import("@megaui/database")>(),
  getPool: () => ({ query }),
}));
vi.mock("@/lib/env", () => ({ getRuntimeSecrets: () => ({ betterAuthSecret: randomBytes(32) }) }));

const bearer = randomBytes(32).toString("hex");
const from = "notify@example.invalid";
const override = { host: "mail.example.invalid", port: 465, secure: true, from, user: "", secret: "" };
const key = "notification-1";
const store = new MemoryIdempotencyStore();

function post(locale = "en", attempted?: string) {
  return POST(new Request("http://localhost/api/internal/notifications/email", {
    method: "POST",
    headers: {
      authorization: `Bearer ${bearer}`, "idempotency-key": key,
      ...(attempted === undefined ? {} : { "X-First-Attempt-At": attempted }),
    },
    body: JSON.stringify({
      event_type: "issue.comment.created",
      recipient: { username: "tester", email: "tester@example.com" },
      locale,
      payload: {
        actorUsername: "alice", issueLink: "https://example.com/issues/1",
        issueTitle: "Bug", commentExcerpt: "Looks good",
      },
    }),
  }));
}

async function expectFailure(category: "configuration" | "provider") {
  const response = await post();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ code: "upstream_unavailable", message: "email delivery failed" });
  expect(vi.mocked(console.warn).mock.calls).toEqual([["internal email: delivery failed", category]]);
}

describe("internal email runtime", () => {
  const sender = mail.createEmailSender({ defaultFrom: from, provider: { kind: "test" } });

  beforeEach(() => {
    vi.stubEnv("INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS", undefined);
    vi.stubEnv("AUTH_MODE", "legacy");
    vi.stubEnv("AUTH_PROVIDER", undefined);
    vi.stubEnv("MEGA2_INTERNAL_MAIL_BEARER", bearer);
    vi.stubEnv("EMAIL_PROVIDER", "test");
    vi.stubEnv("EMAIL_DEFAULT_FROM", from);
    vi.stubEnv("SMTP_HOST", "smtp.example.invalid");
    vi.stubEnv("SMTP_PORT", "587");
    vi.stubEnv("SMTP_USER", undefined);
    vi.stubEnv("SMTP_PASS", undefined);
    vi.stubEnv("RESEND_API_KEY", randomBytes(24).toString("hex"));
    setInternalEmailIdempotencyStoreForTests(store);
    query.mockReset().mockResolvedValue({ rows: [] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(store, "reserve");
    vi.spyOn(mail, "createEmailSender").mockReturnValue(sender);
  });

  afterEach(() => {
    setInternalEmailIdempotencyStoreForTests(null);
    setInternalEmailSenderForTests(null);
    store.clear();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["test", "smtp", "resend"])("resolves %s per request", async kind => {
    vi.stubEnv("EMAIL_PROVIDER", kind);
    expect((await post()).status).toBe(202);
    expect(mail.createEmailSender).toHaveBeenCalledWith(resolveAuthMailRuntime());
    expect((await store.get(key))?.state).toBe("succeeded");
  });

  it("prefers saved SMTP even without an environment selector", async () => {
    vi.stubEnv("EMAIL_PROVIDER", undefined);
    query.mockResolvedValue({ rows: [{ value: JSON.stringify(override) }] });
    expect((await post()).status).toBe(202);
    expect(mail.createEmailSender).toHaveBeenCalledWith({
      defaultFrom: from, provider: { kind: "smtp", config: {
        host: override.host, port: 465, secure: true, requireTLS: false, auth: undefined,
      } },
    });
  });

  it.each(["read", "json", "schema", "decrypt", "selector", "from", "invalid", "smtp", "resend"])(
    "leaves no reservation on %s failure", async failure => {
      switch (failure) {
        case "read": query.mockRejectedValue(new Error("private diagnostic")); break;
        case "json": query.mockResolvedValue({ rows: [{ value: "{" }] }); break;
        case "schema": query.mockResolvedValue({ rows: [{ value: "{}" }] }); break;
        case "decrypt": query.mockResolvedValue({ rows: [{ value: JSON.stringify({
          ...override, user: "mailer", secret: randomBytes(42).toString("base64"),
        }) }] }); break;
        case "selector": vi.stubEnv("EMAIL_PROVIDER", undefined); break;
        case "from": vi.stubEnv("EMAIL_DEFAULT_FROM", undefined); break;
        case "invalid": vi.stubEnv("EMAIL_PROVIDER", "unknown"); break;
        case "smtp": vi.stubEnv("EMAIL_PROVIDER", "smtp"); vi.stubEnv("SMTP_PORT", "0"); break;
        case "resend": vi.stubEnv("EMAIL_PROVIDER", "resend"); vi.stubEnv("RESEND_API_KEY", undefined); break;
      }
      await expectFailure("configuration");
      expect(store.reserve).not.toHaveBeenCalled();
      expect(await store.get(key)).toBeUndefined();
      expect(mail.createEmailSender).not.toHaveBeenCalled();
    },
  );

  it.each(["throw", "result"])("redacts a provider %s and permits retry", async kind => {
    const send = vi.spyOn(sender, "sendEmail");
    const message = randomBytes(20).toString("hex");
    if (kind === "throw") send.mockRejectedValueOnce(new Error(message));
    else send.mockResolvedValueOnce({ success: false, error: { name: "gateway", message } });
    await expectFailure("provider");
    expect((await store.get(key))?.state).toBe("failed");
    expect((await post()).status).toBe(202);
    expect(send).toHaveBeenCalledTimes(2);
    expect((await store.get(key))?.state).toBe("succeeded");
  });

  it("replays or rejects a conflict without consulting a broken mail configuration", async () => {
    const first = await post();
    expect(first.status).toBe(202);
    const deliveryId = (await first.json()).delivery_id;
    query.mockRejectedValue(new Error("configuration unavailable"));
    expect(await (await post()).json()).toEqual({ delivery_id: deliveryId, accepted: true, duplicate: true });
    const conflict = await post("zh");
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "idempotency_conflict" });
    expect(query).toHaveBeenCalledTimes(1);
    expect(mail.createEmailSender).toHaveBeenCalledTimes(1);
    expect(store.reserve).toHaveBeenCalledTimes(1);
  });

  it("checks active and blocked owners before reading settings", async () => {
    const send = vi.spyOn(sender, "sendEmail").mockRejectedValueOnce(new Error("test failure"));
    await expectFailure("provider");
    const attempt = await store.get(key);
    if (!attempt) throw new Error("expected a failed claim");
    const owner = await store.reserve(key, attempt.fingerprint, "test");
    if (owner.kind !== "claimed") throw new Error("expected a retry owner");
    query.mockRejectedValue(new Error("configuration unavailable"));
    expect((await post()).status).toBe(425);
    expect(await store.finish(key, owner.owner, "failed")).toBe(true);
    expect(await store.reserve(key, attempt.fingerprint, "smtp")).toEqual({ kind: "blocked" });
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "blocked_reconciliation" });
    expect(query).toHaveBeenCalledTimes(1);
    expect(mail.createEmailSender).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("measures configuration construction separately from settings I/O", () => {
    for (const kind of ["test", "smtp", "resend"]) {
      vi.stubEnv("EMAIL_PROVIDER", kind);
      const samples = Array.from({ length: 1000 }, () => {
        const start = performance.now();
        resolveAuthMailRuntime();
        return performance.now() - start;
      }).sort((a, b) => a - b);
      console.info("KUI10_CONFIG_P95_MS", kind, samples[949]);
      expect(samples[949]).toBeLessThan(0.1);
    }
  });

  it("rejects an invalid window before claim or delivery", async () => {
    vi.stubEnv("INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS", "24");
    await expectFailure("configuration");
    expect(store.reserve).not.toHaveBeenCalled();
    expect(mail.createEmailSender).not.toHaveBeenCalled();
  });

  it.each([
    ["2026-12-17T12:05:00Z", 202],
    ["2026-12-17T12:05:00.000000001Z", 400],
    ["2026-12-14T12:00:00Z", 422],
    ["2026-12-14T12:00:00.000000001Z", 202],
  ] as const)("compares %s to the exact database cutoff", async (header, status) => {
    const nowMicros = BigInt(Date.parse("2026-12-17T12:00:00Z")) * 1000n;
    vi.spyOn(store, "sweep").mockResolvedValue({ deleted: 0, nowMicros });
    const send = vi.fn(async () => ({ ok: true as const }));
    setInternalEmailSenderForTests(send);
    expect((await post("en", header)).status).toBe(status);
    expect(send).toHaveBeenCalledTimes(status === 202 ? 1 : 0);
  });

  function useResend() {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    const send = vi.fn<mail.ResendClientLike["emails"]["send"]>(async () => ({
      data: { id: "accepted" }, error: null,
    }));
    vi.mocked(mail.createEmailSender).mockImplementation(config => {
      if (config.provider.kind !== "resend") return sender;
      return new mail.EmailSender({
        ...config, provider: { ...config.provider, client: { emails: { send } } },
      });
    });
    return send;
  }

  it("sends the same key through the production sender on takeover and refuses stale completion", async () => {
    const send = useResend();
    let accept!: () => void;
    let arrived!: () => void;
    const started = new Promise<void>(resolve => { arrived = resolve; });
    const waiting = new Promise<void>(resolve => { accept = resolve; });
    send.mockImplementationOnce(async () => {
      arrived();
      await waiting;
      return { data: { id: "old" }, error: null };
    });
    const old = post();
    try {
      await started;
      const row = await store.get(key);
      expect(row?.submitted).toEqual(expect.any(String));
      if (!row) throw new Error("missing in-flight attempt");
      row.expired = true;
      const response = await post();
      expect(response.status).toBe(202);
      expect((await store.get(key))?.submitted).toEqual(row.submitted);
      expect((await store.get(key))?.owner).not.toBe(row.owner);
      expect(send.mock.calls.map(([, request]) => request?.idempotencyKey)).toEqual([key, key]);
    } finally {
      accept();
      await old;
    }
    expect(await (await old).json()).toMatchObject({ duplicate: true });
    expect((await store.get(key))?.state).toBe("succeeded");
  });

  it("never invokes the client when the dispatch update misses or fails", async () => {
    const send = useResend();
    const mark = vi.spyOn(store, "markSubmitted").mockResolvedValueOnce(false);
    expect((await post()).status).toBe(425);
    expect((await store.get(key))?.submitted).toBeNull();
    store.clear();
    mark.mockRejectedValueOnce(new Error("private database diagnostic"));
    expect((await post()).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["failed", "expired"])("blocks saved SMTP takeover of a submitted Resend %s", async state => {
    const send = useResend();
    send.mockRejectedValueOnce(new Error("response timeout"));
    await expectFailure("provider");
    const row = await store.get(key);
    if (!row?.submitted) throw new Error("missing submission");
    expect(row.state).toBe("failed");
    if (state === "expired") {
      row.state = "in_progress";
      row.expired = true;
    }
    const smtp = vi.spyOn(sender, "sendEmail");
    send.mockClear();
    query.mockResolvedValue({ rows: [{ value: JSON.stringify(override) }] });
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "blocked_reconciliation" });
    expect((await store.get(key))?.state).toBe("blocked_reconciliation");
    expect(smtp).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    { command: "CONN", originalCode: "ECONNREFUSED" as const },
    { command: "AUTH LOGIN", responseCode: 535 },
    { command: "MAIL FROM", responseCode: 451 },
    { command: "RCPT TO", responseCode: 550 },
  ])("retries a definite single-recipient $command failure", async evidence => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    const send = vi.spyOn(sender, "sendEmail").mockResolvedValueOnce({
      success: false, error: { ...evidence, provider: "smtp", name: "SmtpError", message: "private" },
    });
    await expectFailure("provider");
    const first = await store.get(key);
    expect(first?.state).toBe("failed");
    expect(first?.submitted).toEqual(expect.any(String));
    expect((await post()).status).toBe(202);
    expect((await store.get(key))?.submitted).toBe(first?.submitted);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    { command: "CONN", code: "ESOCKET" }, { command: "CONN", code: "ECONNREFUSED" },
    { command: "AUTH" }, { command: "RCPT TO", responseCode: 250 },
    { command: "DATA", responseCode: 550 }, { code: "ETIMEDOUT" },
  ])("blocks an ambiguous SMTP response %j and emits only redacted hints", async evidence => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    const send = vi.spyOn(sender, "sendEmail").mockResolvedValueOnce({
      success: false, error: { ...evidence, provider: "smtp", name: "SmtpError", message: "private" },
    });
    for (let i = 0; i < 2; i++) {
      const response = await post();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "blocked_reconciliation" });
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.warn).mock.calls).toEqual([["internal email: reconciliation required", {
      provider: "smtp", reason: "delivery_unknown", action: "check provider logs before resending",
    }]]);
  });

  it("fails closed if persisting a definite SMTP rejection fails", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    const send = vi.spyOn(sender, "sendEmail").mockResolvedValueOnce({
      success: false,
      error: { name: "SmtpError", provider: "smtp", message: "private", command: "AUTH", responseCode: 535 },
    });
    vi.spyOn(store, "finish").mockRejectedValueOnce(new Error("private database diagnostic"));
    expect((await post()).status).toBe(503);
    const row = await store.get(key);
    if (!row?.submitted) throw new Error("missing first submission");
    expect(row.state).toBe("in_progress");
    row.expired = true;
    expect((await post()).status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith("internal email: reconciliation required", expect.any(Object));
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("private");
  });
});

describe("email reconciliation schedule", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs once at startup, serializes pages, and retries the exact cursor after a full cooldown", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const page = { high: "private-high", last: "private-low", started: "2026-12-16T01:20:00.000001Z", scanned: 128, blocked: 0, done: false };
    let release!: (value: typeof page) => void;
    const first = new Promise<typeof page>(resolve => { release = resolve; });
    const scan = vi.fn().mockReturnValueOnce(first)
      .mockRejectedValueOnce(new Error("private connection error"))
      .mockResolvedValue({ ...page, done: true });
    const rotation = startEmailReconciliation(scan);
    try {
      expect(startEmailReconciliation(scan)).toBe(rotation);
      expect(scan.mock.calls).toEqual([[undefined]]);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(scan).toHaveBeenCalledTimes(1);
      release(page);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(scan).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const round = { high: page.high, started: page.started, cursor: page.last };
      expect(scan).toHaveBeenLastCalledWith(round);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(scan).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(scan.mock.calls).toEqual([[undefined], [round], [round]]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(scan).toHaveBeenLastCalledWith(undefined);
      expect(info.mock.calls.map(call => call[1].pages)).toEqual([1, 2, 1]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify([info.mock.calls, warn.mock.calls])).not.toContain("private");
    } finally {
      release(page);
      await rotation.close();
    }
    await vi.advanceTimersByTimeAsync(120_000);
    expect(scan).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops on a database switch and closing an absent singleton never starts a page", async () => {
    vi.useFakeTimers();
    vi.stubEnv("DATABASE_URL", "postgresql://first.invalid/isolated");
    vi.spyOn(console, "info").mockImplementation(() => {});
    const scan = vi.fn().mockResolvedValue({ done: true, blocked: 0, started: "now" });
    try {
      await stopEmailReconciliation();
      expect(vi.getTimerCount()).toBe(0);
      const initial = startEmailReconciliation(scan);
      await vi.advanceTimersByTimeAsync(1);
      vi.stubEnv("DATABASE_URL", "postgresql://second.invalid/isolated");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(scan).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(startEmailReconciliation(scan)).not.toBe(initial);
      await stopEmailReconciliation();
      await stopEmailReconciliation();
      expect(scan).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      await stopEmailReconciliation();
      vi.unstubAllEnvs();
    }
  });

  it("does not reschedule when closed with a page outstanding", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const scan = vi.fn(async () => { throw new Error("unavailable"); });
    await startEmailReconciliation(scan).close();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(scan).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(vi.getTimerCount()).toBe(0);
  });
});
