// megaui-only (HSG-01): Better Auth human-only session plugin allowlist and cookie-only header guard.
import { FEISHU_LOGIN_PLUGIN_ID } from "./feishu-login/plugin";
import { FEISHU_LOGIN_OPERATION_POLICY_ID } from "./feishu-login/policy";

/** Better Auth plugin ID for the identity-write guard registered by `createAuth`. */
export const IDENTITY_WRITE_GUARD_PLUGIN_ID = "megaui-identity-write-guard";

/** Better Auth built-in `admin` plugin ID (schema fields retained; writes closed by ADM-18). */
export const BETTER_AUTH_ADMIN_PLUGIN_ID = "admin";

/** Stable log key emitted before throwing on any non-allowlisted Better Auth plugin. */
export const HUMAN_ONLY_AUTH_PLUGIN_VIOLATION = "HUMAN_ONLY_AUTH_PLUGIN_VIOLATION";

/**
 * Exact runtime allowlist of Better Auth plugins permitted in `createAuth()` (ADR-HSG-01).
 * Any token/API-key/bearer/JWT/OIDC/MCP/OAuth/anonymous/multi-session/device or unknown
 * plugin is rejected fail-closed at startup.
 */
export const HUMAN_ONLY_AUTH_PLUGIN_IDS = Object.freeze([
  FEISHU_LOGIN_OPERATION_POLICY_ID,
  IDENTITY_WRITE_GUARD_PLUGIN_ID,
  BETTER_AUTH_ADMIN_PLUGIN_ID,
  FEISHU_LOGIN_PLUGIN_ID,
] as const);

export type HumanOnlyAuthPluginId = (typeof HUMAN_ONLY_AUTH_PLUGIN_IDS)[number];

const HUMAN_ONLY_AUTH_PLUGIN_ID_SET: ReadonlySet<string> = new Set(HUMAN_ONLY_AUTH_PLUGIN_IDS);
const emittedViolationSignatures = new Set<string>();

export interface HumanOnlyAuthPluginLike {
  readonly id?: unknown;
}

export interface AssertHumanOnlyAuthPluginsOptions {
  readonly log?: (key: typeof HUMAN_ONLY_AUTH_PLUGIN_VIOLATION, disallowedIds: readonly string[]) => void;
}

/**
 * Verify that every Better Auth plugin passed to `createAuth()` belongs to the
 * human-only allowlist. Emits `HUMAN_ONLY_AUTH_PLUGIN_VIOLATION` (deduplicated
 * per violation signature within the process, zero secrets) and throws on any
 * disallowed or malformed plugin entry.
 */
export function assertHumanOnlyAuthPlugins(
  plugins: readonly HumanOnlyAuthPluginLike[],
  options: AssertHumanOnlyAuthPluginsOptions = {},
): void {
  const disallowed: string[] = [];
  for (const plugin of plugins) {
    const id = plugin && typeof plugin.id === "string" && plugin.id.trim().length > 0
      ? plugin.id
      : "<missing-plugin-id>";
    if (!HUMAN_ONLY_AUTH_PLUGIN_ID_SET.has(id)) {
      disallowed.push(id);
    }
  }
  if (disallowed.length === 0) return;

  const sortedUnique = Array.from(new Set(disallowed)).sort();
  const signature = sortedUnique.join(",");
  if (!emittedViolationSignatures.has(signature)) {
    emittedViolationSignatures.add(signature);
    const emit = options.log ?? ((key, ids) => console.warn(`${key}: ${ids.join(", ")}`));
    try {
      emit(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION, sortedUnique);
    } catch {
      // Violation rejection must remain fail-closed even if the logger throws.
    }
  }
  throw new Error(
    `${HUMAN_ONLY_AUTH_PLUGIN_VIOLATION}: disallowed Better Auth plugin(s): ${sortedUnique.join(", ")}`,
  );
}

/** Test-only helper to clear the in-process violation log deduplication set. */
export function resetHumanOnlyAuthPluginViolationLogForTests(): void {
  emittedViolationSignatures.clear();
}

/**
 * Request headers that carry non-human / token / service-assertion credentials
 * and must never be accepted by human browser session endpoints (ADR-HSG-02, HSG-07).
 */
export const FORBIDDEN_NON_HUMAN_AUTH_HEADERS = Object.freeze([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-mega-grant-id",
  "x-mega-service-assertion",
] as const);

export type ForbiddenNonHumanAuthHeader = (typeof FORBIDDEN_NON_HUMAN_AUTH_HEADERS)[number];

/**
 * Returns true if `headers` contains any non-human credential header (case-insensitive).
 * Any presence of a forbidden header (even alongside a valid session Cookie) is rejected
 * fail-closed by human session boundaries.
 */
export function hasForbiddenNonHumanAuthHeader(headers: Headers): boolean {
  for (const name of FORBIDDEN_NON_HUMAN_AUTH_HEADERS) {
    if (headers.has(name)) return true;
  }
  return false;
}

/**
 * Returns a fresh `Headers` instance retaining only the `cookie` header (if present),
 * stripping every other request header without mutating the input `Headers`.
 */
export function extractHumanCookieOnlyHeaders(headers: Headers): Headers {
  const sanitized = new Headers();
  const cookie = headers.get("cookie");
  if (cookie !== null) {
    sanitized.set("cookie", cookie);
  }
  return sanitized;
}
