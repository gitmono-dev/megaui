// FSL-156: a Feishu session (FSL-126's `WebActor.kind === "feishu"`) is projected to
// Mega2 with `user.name` = `fs_<Better Auth user ID>`, never the Feishu display name or
// the email local part. Before answering, every other local user's Mega2 user name is
// derived with `deriveMega2Actor` (the same rule as Mega2's `into_login_user`); when one
// of them equals that principal, or the check cannot be completed, the session is
// projected as `null` and the stable log key `FEISHU_LOGIN_PRINCIPAL_CONFLICT` is emitted.
// Legacy actors keep their projection unchanged and run no check. FSL-132: no enterprise
// actor is produced any more and one is never projected (fail-closed).
// FSL-181: a Feishu projection also carries `user.displayName`, computed on every request
// from the local `user` row already read here (`id`, `name`, `email`) by the FSL-153 rule
// (`feishuUserDisplayName`, the public profile's single source); it is never read from the
// projected `user.name`, adds no query and is not stored. Mega2 ignores the extra field and
// authorizes by `user.name` only. Legacy projections carry no `displayName`.
import {
  extractHumanCookieOnlyHeaders,
  hasForbiddenNonHumanAuthHeader,
  type Auth,
} from "@megaui/auth";
import { getPool } from "@megaui/database";
import { feishuUserDisplayName } from "@megaui/engine";

import { getAuth } from "./auth";
import { resolveWebActor, type WebActor } from "./enterprise-session";
import { feishuMega2Principal } from "./mega2-principal";

export interface Mega2RawSession {
  readonly session: Readonly<{ id: string; expiresAt: Date }>;
  readonly user: Readonly<{ id: string; name: string; email: string | null; image: string | null }>;
}

/** A local user whose Mega2 user name may equal a Feishu principal (FSL-156). */
export interface Mega2PrincipalCandidate {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  /**
   * A frozen Mega2 user name that wins over `name` and `email` in `deriveMega2Actor`. Since
   * FSL-139 the production query reads no frozen principal and always answers null; the
   * derivation rule itself is unchanged.
   */
  readonly frozenBackendUsername: string | null;
}

export const FEISHU_LOGIN_PRINCIPAL_CONFLICT = "FEISHU_LOGIN_PRINCIPAL_CONFLICT";

export interface Mega2SessionDependencies {
  readonly readSession: (headers: Headers) => Promise<Mega2RawSession | null>;
  readonly resolveActor: (headers: Headers) => Promise<WebActor | null>;
  /**
   * FSL-156: every local user other than `userId` whose derived Mega2 user name could
   * equal `principal` (a superset is allowed; the handler derives and compares each).
   * Without it a Feishu session is projected as `null`.
   */
  readonly readPrincipalCandidates?: (principal: string, userId: string) => Promise<readonly Mega2PrincipalCandidate[]>;
  /** Receives the stable log key only. Defaults to `console.warn`. */
  readonly log?: (key: typeof FEISHU_LOGIN_PRINCIPAL_CONFLICT) => void;
}

export { feishuMega2Principal };

function rustTrim(value: string): string {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

/** REF-10's WebsiteAuthUserJson::into_login_user actor derivation. */
export function deriveMega2Actor(input: {
  readonly name: string;
  readonly email: string | null;
  readonly frozenBackendUsername?: string | null;
}): string | undefined {
  if (input.frozenBackendUsername !== undefined && input.frozenBackendUsername !== null) {
    return input.frozenBackendUsername;
  }
  if (rustTrim(input.name) !== "") return input.name;
  const at = input.email?.indexOf("@") ?? -1;
  const localPart = at < 0 ? undefined : rustTrim(input.email!.slice(0, at));
  return localPart === "" ? undefined : localPart;
}

/**
 * The Mega2 user name a local user acts as, read from the database rather than a session
 * (e.g. to revoke a banned user's Mega2 credentials): `fs_<user ID>` for a user with a
 * Feishu identity or in Feishu mode (FSL-156), otherwise the `deriveMega2Actor` rule.
 */
export function mega2PrincipalOfUser(input: {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  /** The user has a `feishu_identities` row, or the deployment runs in Feishu mode. */
  readonly feishu: boolean;
}): string | undefined {
  if (input.feishu) return feishuMega2Principal(input.userId);
  return deriveMega2Actor({ name: input.name, email: input.email });
}

export interface Mega2SessionProjection {
  readonly session: Readonly<{ id: string; expiresAt: Date }>;
  readonly user: Readonly<{
    id: string;
    name: string;
    email: string | null;
    image: string | null;
    banned: false;
    /** FSL-181: Feishu projections only; absent (no key) from legacy projections. */
    displayName?: string;
  }>;
}

function sameSession(session: Mega2RawSession | null, actor: WebActor | null): session is Mega2RawSession {
  return Boolean(session && actor && session.user.id === actor.userId && session.session.id === actor.sessionId);
}

/**
 * A Feishu actor is projected only when the caller passes `feishuPrincipalChecked`,
 * i.e. after the principal conflict check of FSL-156 found no conflict.
 */
export function projectMega2Session(
  session: Mega2RawSession | null,
  actor: WebActor | null,
  options: Readonly<{ feishuPrincipalChecked?: boolean }> = {},
): Mega2SessionProjection | null {
  if (!sameSession(session, actor) || !actor) return null;
  if (actor.kind === "feishu" && options.feishuPrincipalChecked !== true) return null;
  const name = actor.kind === "feishu"
    ? feishuMega2Principal(actor.userId)
    : deriveMega2Actor({ name: session.user.name, email: session.user.email });
  if (!name) return null;
  const user = {
    id: session.user.id,
    name,
    email: session.user.email,
    image: session.user.image,
    banned: false as const,
  };
  return Object.freeze({
    session: Object.freeze({ id: session.session.id, expiresAt: session.session.expiresAt }),
    user: Object.freeze(actor.kind === "feishu"
      ? {
        ...user,
        displayName: feishuUserDisplayName({ id: session.user.id, name: session.user.name, email: session.user.email }),
      }
      : user),
  });
}

export function readRawSession(auth: Auth, headers: Headers): Promise<Mega2RawSession | null> {
  return auth.api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  }).then(result => {
    if (!result) return null;
    // ADM-21: an active ban makes the old cookie a null projection. Unban requires a new login.
    if ("banned" in result.user && result.user.banned === true) return null;
    // HSG-02: defense-in-depth — an impersonated session is never projected to Mega2.
    const impersonatedBy = "impersonatedBy" in result.session ? result.session.impersonatedBy : null;
    if (typeof impersonatedBy === "string" && impersonatedBy.trim() !== "") return null;
    return {
      session: { id: result.session.id, expiresAt: result.session.expiresAt },
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email ?? null,
        image: result.user.image ?? null,
      },
    };
  });
}

/**
 * True only when the check completed and no other local user derives `principal`.
 * Every failure (missing port, query error, malformed row) answers false.
 */
async function feishuPrincipalIsFree(
  dependencies: Mega2SessionDependencies,
  principal: string,
  userId: string,
): Promise<boolean> {
  if (!dependencies.readPrincipalCandidates) return false;
  try {
    const candidates = await dependencies.readPrincipalCandidates(principal, userId);
    if (!Array.isArray(candidates)) return false;
    for (const candidate of candidates) {
      if (!candidate || typeof candidate.id !== "string" || typeof candidate.name !== "string"
        || (candidate.email !== null && typeof candidate.email !== "string")
        || (candidate.frozenBackendUsername !== null && typeof candidate.frozenBackendUsername !== "string")) return false;
      if (candidate.id === userId) continue;
      const derived = deriveMega2Actor({
        name: candidate.name,
        email: candidate.email,
        frozenBackendUsername: candidate.frozenBackendUsername,
      });
      if (derived === principal) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function emitPrincipalConflict(dependencies: Mega2SessionDependencies): void {
  try {
    (dependencies.log ?? (key => console.warn(key)))(FEISHU_LOGIN_PRINCIPAL_CONFLICT);
  } catch {
    // The response does not depend on the logger.
  }
}

export function createMega2SessionResponseHandler(dependencies: Mega2SessionDependencies) {
  return async (request: Request): Promise<Response> => {
    try {
      // HSG-02 / ADR-HSG-02: human session projection accepts pure browser Cookie requests only.
      // Any forbidden non-human credential header (even paired with a valid Cookie) or missing/blank
      // Cookie short-circuits fail-closed to 200 null + no-store before touching session resolvers.
      const rawCookie = request.headers.get("cookie");
      if (hasForbiddenNonHumanAuthHeader(request.headers) || !rawCookie || rawCookie.trim() === "") {
        return Response.json(null, {
          status: 200,
          headers: { "cache-control": "no-store" },
        });
      }
      const cookieOnlyHeaders = extractHumanCookieOnlyHeaders(request.headers);
      const actor = await dependencies.resolveActor(cookieOnlyHeaders);
      if (!actor) {
        return Response.json(null, {
          status: 200,
          headers: { "cache-control": "no-store" },
        });
      }
      const session = await dependencies.readSession(cookieOnlyHeaders);
      let feishuPrincipalChecked = false;
      if (actor.kind === "feishu" && sameSession(session, actor)) {
        feishuPrincipalChecked = await feishuPrincipalIsFree(dependencies, feishuMega2Principal(actor.userId), actor.userId);
        if (!feishuPrincipalChecked) emitPrincipalConflict(dependencies);
      }
      const projected = projectMega2Session(session, actor, { feishuPrincipalChecked });
      return Response.json(projected, {
        status: 200,
        headers: { "cache-control": "no-store" },
      });
    } catch {
      return Response.json(null, {
        status: 200,
        headers: { "cache-control": "no-store" },
      });
    }
  };
}

/**
 * The prefilter keeps every user whose derived Mega2 user name can equal `principal`:
 * a `name` equal to it (a non-blank `name` is used verbatim), or an email containing it
 * (the trimmed local part). The handler then applies `deriveMega2Actor` to each row.
 * FSL-139: no frozen principal is read, so every row carries `frozenBackendUsername: null`.
 */
async function readPrincipalCandidates(principal: string, userId: string): Promise<readonly Mega2PrincipalCandidate[]> {
  const result = await getPool().query<Omit<Mega2PrincipalCandidate, "frozenBackendUsername">>(
    `select candidate.id as "id",
            candidate.name as "name",
            candidate.email as "email"
       from "user" as candidate
      where candidate.id <> $2
        and (candidate.name = $1
             or strpos(candidate.email, $1) > 0)`,
    [principal, userId],
  );
  return result.rows.map(row => ({ id: row.id, name: row.name, email: row.email, frozenBackendUsername: null }));
}

const productionHandler = createMega2SessionResponseHandler({
  readSession: headers => readRawSession(getAuth(), headers),
  resolveActor: resolveWebActor,
  readPrincipalCandidates,
});

export function getMega2SessionResponse(request: Request): Promise<Response> {
  return productionHandler(request);
}
