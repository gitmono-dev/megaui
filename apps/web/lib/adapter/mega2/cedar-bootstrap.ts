// megaui-only: bootstrap a Feishu system admin as Mega2's Cedar root admin
// (`POST /api/v1/admin/cedar/bootstrap-root-admin`).
//
// - Authenticates only with the internal admin Bearer (`MEGA2_INTERNAL_ADMIN_BEARER`);
//   no user cookie is ever forwarded. Without the Bearer or `MEGA2_PUBLIC_BASE_URL`
//   the call is skipped with no request.
// - Runs on the Feishu sign-in path after the login proof committed, so it never
//   throws: every outcome is a `Mega2CedarBootstrapOutcome` value. A 409 means Mega2
//   already has a non-placeholder root admin and is the benign, idempotent result of
//   every later admin sign-in.

import { commonResultWireSchema, resolveMega2BaseUrl } from "@megaui/engine";
import { z } from "zod";

import { getMega2InternalAdminBearer } from "../../env";

export const MEGA2_CEDAR_BOOTSTRAP_PATH = "/api/v1/admin/cedar/bootstrap-root-admin";

/** Bound on the sign-in latency the bootstrap call may add. */
export const MEGA2_CEDAR_BOOTSTRAP_TIMEOUT_MS = 5_000;

const bootstrappedWireSchema = z.object({
  bootstrapped: z.literal(true),
  username: z.string().min(1),
  removed_placeholders: z.array(z.string()),
});

/**
 * Why an attempted bootstrap did not complete:
 * - `MEGA2_ADMIN_BEARER_INVALID`: the Bearer is set but too short; nothing was sent.
 * - `MEGA2_REJECTED`: a non-2xx status other than 409, or `req_result: false`.
 * - `MEGA2_REDIRECT`: Mega2 answered with a redirect, which is never followed.
 * - `MEGA2_UNREACHABLE`: no response (network error or timeout); outcome unknown.
 * - `MEGA2_INVALID_RESPONSE`: a 2xx response that is not the pinned contract; outcome unknown.
 */
export type Mega2CedarBootstrapFailureCode =
  | "MEGA2_ADMIN_BEARER_INVALID"
  | "MEGA2_REJECTED"
  | "MEGA2_REDIRECT"
  | "MEGA2_UNREACHABLE"
  | "MEGA2_INVALID_RESPONSE";

export type Mega2CedarBootstrapOutcome =
  | {
    readonly status: "bootstrapped";
    readonly username: string;
    readonly removedPlaceholders: readonly string[];
  }
  | { readonly status: "already_bootstrapped" }
  | { readonly status: "skipped"; readonly reason: "unconfigured" | "invalid_principal" }
  | {
    readonly status: "failed";
    readonly code: Mega2CedarBootstrapFailureCode;
    readonly message: string;
    /** The HTTP status Mega2 answered with; absent when there was no response. */
    readonly statusCode?: number;
  };

export interface BootstrapMega2CedarRootAdminOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

const MAX_MESSAGE_LENGTH = 200;

function failed(
  code: Mega2CedarBootstrapFailureCode,
  message: string,
  statusCode?: number,
): Mega2CedarBootstrapOutcome {
  return {
    status: "failed",
    code,
    message: message.slice(0, MAX_MESSAGE_LENGTH),
    ...(statusCode === undefined ? {} : { statusCode }),
  };
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** A Feishu principal: `fs_` followed by a non-empty user ID without whitespace. */
function isFeishuPrincipal(username: string): boolean {
  return /^fs_\S+$/.test(username);
}

export async function bootstrapMega2CedarRootAdmin(
  username: string,
  options: BootstrapMega2CedarRootAdminOptions = {},
): Promise<Mega2CedarBootstrapOutcome> {
  if (!isFeishuPrincipal(username)) {
    return { status: "skipped", reason: "invalid_principal" };
  }
  const env = options.env ?? process.env;
  if (!env.MEGA2_PUBLIC_BASE_URL?.trim()) {
    return { status: "skipped", reason: "unconfigured" };
  }
  let bearer: string | null;
  try {
    bearer = getMega2InternalAdminBearer(env);
  } catch {
    return failed(
      "MEGA2_ADMIN_BEARER_INVALID",
      "MEGA2_INTERNAL_ADMIN_BEARER is set but shorter than 32 characters",
    );
  }
  if (!bearer) {
    return { status: "skipped", reason: "unconfigured" };
  }

  const timeoutMs = options.timeoutMs ?? MEGA2_CEDAR_BOOTSTRAP_TIMEOUT_MS;
  let response: Response;
  let raw: string;
  try {
    response = await fetch(`${resolveMega2BaseUrl(env)}${MEGA2_CEDAR_BOOTSTRAP_PATH}`, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${bearer}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ username }),
      // The Bearer is never replayed to another location: a redirect is an answer, not a hop.
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    raw = await response.text();
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return failed(
      "MEGA2_UNREACHABLE",
      name === "TimeoutError" || name === "AbortError"
        ? `mega2 cedar bootstrap timed out after ${timeoutMs}ms`
        : "mega2 cedar bootstrap request failed before a response",
    );
  }

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return failed(
      "MEGA2_REDIRECT",
      "mega2 cedar bootstrap answered with a redirect",
      response.status > 0 ? response.status : undefined,
    );
  }
  if (response.status === 409) {
    return { status: "already_bootstrapped" };
  }
  const envelope = commonResultWireSchema(z.unknown()).safeParse(parseJson(raw));
  if (!response.ok) {
    const detail = envelope.success ? envelope.data.err_message.trim() : "";
    return failed(
      "MEGA2_REJECTED",
      detail || `mega2 cedar bootstrap answered HTTP ${response.status}`,
      response.status,
    );
  }
  if (!envelope.success) {
    return failed(
      "MEGA2_INVALID_RESPONSE",
      "mega2 cedar bootstrap response does not match CommonResult",
      response.status,
    );
  }
  if (!envelope.data.req_result) {
    return failed(
      "MEGA2_REJECTED",
      envelope.data.err_message.trim() || "mega2 cedar bootstrap was rejected",
      response.status,
    );
  }
  const data = bootstrappedWireSchema.safeParse(envelope.data.data);
  if (!data.success) {
    return failed(
      "MEGA2_INVALID_RESPONSE",
      "mega2 cedar bootstrap data does not match the pinned contract",
      response.status,
    );
  }
  return {
    status: "bootstrapped",
    username: data.data.username,
    removedPlaceholders: data.data.removed_placeholders,
  };
}
