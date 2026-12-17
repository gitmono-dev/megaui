// megaui:libs/email/internal/notifications-email.ts@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-05):
// - Bearer verify via `@megaui/engine` (`compareBearerToken` / `extractBearerToken`).
// - Resolve mail settings before claiming, send via `@megaui/email` and redact failures.
// - KUI-35 blocks late or ambiguous retries and emits redacted reconciliation hints.
// - KUI-17 records submission before I/O and forwards the inbound key to Resend.
// - Validate the optional first-attempt time against the database clock before replay.
// - Replay stable UUIDv5 delivery IDs from shared PostgreSQL state. Return 425 for
//   active leases and 409 for blocked reconciliation without polling or sending.

import { readMailOverride } from "../mail-settings";
import { resolveAuthMailRuntime } from "../email-runtime";
import { resolveAuthMode } from "@megaui/core";
import {
  createEmailSender,
  generateProductNotificationEmail,
  isProductEventType,
  type EmailTemplate,
  type EmailResponse,
  type ProductEventType,
} from "@megaui/email";

import { extractBearerToken, verifyInternalMailBearer } from "./bearer";
import {
  defaultIdempotencyStore,
  fingerprintInternalEmailBody,
  deliveryIdFor,
  replay,
  needsReconciliation,
  retryHorizonHours,
  type IdempotencyStore,
} from "./idempotency-store";

export { MemoryIdempotencyStore } from "./idempotency-store";

export type InternalEmailErrorCode =
  | "invalid_request"
  | "invalid_first_attempt_at"
  | "retry_horizon_expired"
  | "unauthorized"
  | "retired"
  | "unsupported_event"
  | "invalid_payload"
  | "idempotency_conflict"
  | "idempotency_in_progress"
  | "blocked_reconciliation"
  | "upstream_unavailable";

type ErrorBody = {
  code: InternalEmailErrorCode;
  message: string;
};

export type ProductEmailSendArgs = {
  to: string;
  template: EmailTemplate;
  eventType: ProductEventType;
  deliveryId: string;
  idempotencyKey: string;
};

export type ProductEmailSender = (
  args: ProductEmailSendArgs,
) => Promise<{ ok: true } | { ok: false; message?: string; smtpRejected?: boolean }>;

function rejectedBeforeData(to: string, error: EmailResponse["error"]): boolean {
  if (error?.provider !== "smtp" || !/^[^@\s,;:<>"()]+@[^@\s,;:<>"()]+$/.test(to)) return false;
  if (error.command === "CONN") return error.originalCode === "ECONNREFUSED";
  const code = error.responseCode;
  return code !== undefined && Number.isInteger(code) && code >= 400 && code <= 599 &&
    /^(?:AUTH(?: [A-Z0-9_-]+)?|MAIL FROM|RCPT TO)$/.test(error.command ?? "");
}

function warnSmtp() {
  console.warn("internal email: reconciliation required", {
    provider: "smtp", reason: "delivery_unknown", action: "check provider logs before resending",
  });
}

async function createProductionSender() {
  const runtime = (await readMailOverride()) ?? resolveAuthMailRuntime();
  const sender = createEmailSender(runtime);
  const send: ProductEmailSender = async args => {
    const result = await sender.sendEmail({
      to: args.to,
      subject: args.template.subject,
      html: args.template.html,
      idempotencyKey: args.idempotencyKey,
    });
    return result.success ? { ok: true } : { ok: false, smtpRejected: rejectedBeforeData(args.to, result.error) };
  };
  return { send, provider: runtime.provider.kind };
}

let testSender: { send: ProductEmailSender; provider: string } | null = null;
let idempotencyStore: IdempotencyStore = defaultIdempotencyStore;

/**
 * Resolve the mode needed by this legacy-only entry point without opening a
 * database, through `resolveAuthMode` (FSL-132). Feishu mode is retired, and a
 * pair `resolveAuthMode` refuses fails closed as retired rather than
 * accidentally preserving the old API.
 */
export function resolveInternalEmailMode(source: NodeJS.Dict<string> = process.env): "legacy" | "retired" {
  try {
    return resolveAuthMode({ AUTH_MODE: source.AUTH_MODE, AUTH_PROVIDER: source.AUTH_PROVIDER }).mode === "legacy"
      ? "legacy"
      : "retired";
  } catch {
    return "retired";
  }
}

export function setInternalEmailSenderForTests(sender: ProductEmailSender | null, provider = "test"): void {
  testSender = sender ? { send: sender, provider } : null;
}

export function setInternalEmailIdempotencyStoreForTests(
  store: IdempotencyStore | null,
): void {
  idempotencyStore = store ?? defaultIdempotencyStore;
}

function isCompatibilityRecipient(value: string): boolean {
  return /(?:^|[<@\s])identity\.invalid(?:[>\s,;]|$)/iu.test(value);
}

function jsonError(status: number, code: InternalEmailErrorCode, message: string): Response {
  const body: ErrorBody = { code, message };
  return Response.json(body, { status });
}

function existingResponse(kind: "duplicate" | "awaiting" | "conflict" | "blocked", key: string): Response {
  switch (kind) {
    case "duplicate":
      return Response.json({ delivery_id: deliveryIdFor(key), accepted: true, duplicate: true }, { status: 202 });
    case "blocked":
      return jsonError(409, "blocked_reconciliation", "email delivery requires reconciliation");
    case "conflict":
      return jsonError(409, "idempotency_conflict", "Idempotency-Key conflict");
    case "awaiting":
      return jsonError(425, "idempotency_in_progress", "Idempotency-Key is still in progress; retry the same key");
  }
}

function deliveryFailed(category: "configuration" | "provider" | "storage"): Response {
  console.warn("internal email: delivery failed", category);
  return jsonError(503, "upstream_unavailable", "email delivery failed");
}

// Round up only sub-microsecond tails. Both database cutoffs are integral microseconds.
function parseFirstAttempt(value: string): bigint | undefined {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?Z$/.exec(value);
  if (!match) return;
  const canonical = `${match[1]}.000Z`;
  const ms = Date.parse(canonical);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== canonical) return;
  const fraction = match[2] ?? "";
  const micros = BigInt(fraction.slice(0, 6).padEnd(6, "0"));
  return BigInt(ms) * 1000n + micros + (/[1-9]/.test(fraction.slice(6)) ? 1n : 0n);
}

function invalidFirstAttempt() {
  return jsonError(400, "invalid_first_attempt_at", "invalid X-First-Attempt-At");
}

async function dispatch(
  store: IdempotencyStore, fingerprint: string, args: ProductEmailSendArgs, firstAttempt: bigint | undefined,
): Promise<Response> {
  let hours;
  try {
    hours = retryHorizonHours();
  } catch {
    return deliveryFailed("configuration");
  }
  const { nowMicros } = await store.sweep();
  if (firstAttempt !== undefined) {
    if (firstAttempt > nowMicros + 300_000_000n) return invalidFirstAttempt();
    if (nowMicros - firstAttempt >= BigInt(hours) * 3_600_000_000n) {
      return jsonError(422, "retry_horizon_expired", "email retry horizon expired");
    }
  }

  const key = args.idempotencyKey;
  const row = await store.get(key);
  const previous = replay(row, fingerprint);
  if (previous) return existingResponse(previous.kind, key);

  async function latest() {
    const winner = replay(await store.get(key), fingerprint);
    return existingResponse(winner?.kind ?? "awaiting", key);
  }

  // Already unsafe under the original provider, regardless of current settings.
  if (row && needsReconciliation(row, row.provider)) {
    if (!await store.block(key, row, row.provider)) return latest();
    if (row.provider === "smtp") warnSmtp();
    return existingResponse("blocked", key);
  }

  let sender;
  try {
    sender = testSender ?? await createProductionSender();
  } catch {
    return deliveryFailed("configuration");
  }
  const reservation = await store.reserve(key, fingerprint, sender.provider);
  if (reservation.kind !== "claimed") return existingResponse(reservation.kind, key);

  const { owner } = reservation;
  const { provider } = sender;
  const until = firstAttempt === undefined ? undefined : firstAttempt + BigInt(hours) * 3_600_000_000n;
  const marked = await store.markSubmitted(key, owner, fingerprint, provider, until);
  if (marked !== true) {
    const current = await store.get(key);
    if (current?.owner === owner && current.state === "in_progress" && current.fingerprint === fingerprint &&
        current.provider === provider) {
      if (current.resendExpired) await store.block(key, current, provider, owner);
      else if (marked === "horizon") {
        // This owner never dispatched. A prior definite rejection stays retryable.
        await store.finish(key, owner, "failed", hours);
      }
    }
    if (marked === "horizon") return jsonError(422, "retry_horizon_expired", "email retry horizon expired");
    return latest();
  }

  let sent = false;
  let rejected = false;
  try {
    const result = await sender.send(args);
    sent = result.ok;
    rejected = !result.ok && result.smtpRejected === true;
  } catch {
    // Never log the provider exception or the rendered message.
  }

  if (!sent && provider === "smtp" && !rejected) {
    warnSmtp();
    const current = await store.get(key);
    if (current?.state === "in_progress" && current.owner === owner && current.provider === provider &&
        current.fingerprint === fingerprint && current.submitted && await store.block(key, current, provider, owner)) {
      return existingResponse("blocked", key);
    }
    return latest();
  }

  let completed;
  try {
    completed = await store.finish(key, owner, sent ? "succeeded" : "failed", hours);
  } catch (error) {
    if (provider === "smtp") warnSmtp();
    throw error;
  }
  if (!completed) {
    if (provider === "smtp") warnSmtp();
    return latest();
  }
  if (!sent) return deliveryFailed("provider");
  return Response.json({ delivery_id: args.deliveryId, accepted: true, duplicate: false }, { status: 202 });
}

/** Handle POST /api/internal/notifications/email. */
export async function handleInternalNotificationEmail(request: Request): Promise<Response> {
  if (resolveInternalEmailMode() !== "legacy") {
    return jsonError(410, "retired", "internal notification email is retired in enterprise mode");
  }

  if (request.method !== "POST") {
    return jsonError(405, "invalid_request", "method not allowed");
  }

  const authorization = request.headers.get("authorization");
  if (!verifyInternalMailBearer(authorization)) {
    if (extractBearerToken(authorization) || authorization) {
      console.warn("internal email: unauthorized request");
    } else {
      console.warn("internal email: missing bearer");
    }
    return jsonError(401, "unauthorized", "missing or invalid bearer");
  }

  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.trim().length === 0) {
    return jsonError(400, "invalid_request", "Idempotency-Key header is required");
  }

  const header = request.headers.get("x-first-attempt-at");
  const firstAttempt = header === null ? undefined : parseFirstAttempt(header);
  if (header !== null && firstAttempt === undefined) return invalidFirstAttempt();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid_request", "request body must be valid JSON");
  }

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return jsonError(400, "invalid_request", "request body must be a JSON object");
  }

  const record = body as Record<string, unknown>;
  const eventType = record.event_type;
  if (typeof eventType !== "string" || eventType.trim().length === 0) {
    return jsonError(400, "invalid_request", "event_type is required");
  }
  if (!isProductEventType(eventType)) {
    return jsonError(422, "unsupported_event", `unsupported event_type: ${eventType}`);
  }

  const recipient = record.recipient;
  if (recipient === null || typeof recipient !== "object" || Array.isArray(recipient)) {
    return jsonError(400, "invalid_request", "recipient is required");
  }
  const recipientRecord = recipient as Record<string, unknown>;
  const username = recipientRecord.username;
  const email = recipientRecord.email;
  if (typeof username !== "string" || username.trim().length === 0) {
    return jsonError(400, "invalid_request", "recipient.username is required");
  }
  if (typeof email !== "string" || email.trim().length === 0) {
    return jsonError(400, "invalid_request", "recipient.email is required");
  }
  if (isCompatibilityRecipient(email)) {
    return jsonError(422, "invalid_payload", "recipient.email cannot use a compatibility address");
  }

  const locale = record.locale;
  if (typeof locale !== "string" || locale.trim().length === 0) {
    return jsonError(400, "invalid_request", "locale is required");
  }

  const payload = record.payload;
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonError(400, "invalid_request", "payload must be an object");
  }

  const payloadRecord = payload as Record<string, unknown>;
  const ctaUrl =
    (typeof payloadRecord.issueLink === "string" && payloadRecord.issueLink)
    || (typeof payloadRecord.clLink === "string" && payloadRecord.clLink)
    || (typeof payloadRecord.referencedLink === "string" && payloadRecord.referencedLink)
    || (typeof payloadRecord.sourceLink === "string" && payloadRecord.sourceLink)
    || "https://example.com";
  const appName = process.env.MEGA_SITE_NAME?.trim() || process.env.MEGA_PRODUCT_NAME?.trim() || "Mega";

  const rendered = generateProductNotificationEmail({
    eventType,
    recipientUsername: username,
    locale,
    ctaUrl,
    appName,
    payload: payloadRecord,
  });
  if (!rendered.ok) {
    return jsonError(422, rendered.code, rendered.message);
  }

  const fingerprint = fingerprintInternalEmailBody({
    event_type: eventType,
    recipient: { username, email },
    locale,
    payload: payload as Record<string, unknown>,
  });

  try {
    return await dispatch(idempotencyStore, fingerprint, {
      to: email,
      template: rendered.template,
      eventType,
      deliveryId: deliveryIdFor(idempotencyKey),
      idempotencyKey,
    }, firstAttempt);
  } catch {
    return deliveryFailed("storage");
  }
}
