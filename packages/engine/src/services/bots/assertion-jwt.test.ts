// BOT-07: Unit tests for 60s HS256 X-Mega-Service-Assertion signer & DEP-SPB-06 receiver bounds.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MegaBadRequestError } from "../../errors";
import {
  MEGA2_BOT_ASSERTION_MAX_BYTES,
  MEGA2_BOT_ASSERTION_TTL_SECONDS,
  signMega2ServiceAssertion,
} from "./assertion-jwt";
import { BotPathDeniedError, BotScopeDeniedError } from "./types";

const VALID_SECRET = "0123456789abcdef0123456789abcdef_mega2_bot_secret";

function decodePart<T>(segment: string): T {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
}

describe("signMega2ServiceAssertion (BOT-07 / DEP-SPB-06)", () => {
  it("signs a valid 60s HS256 JWT with exact header/claims and strips non-mega2 scopes", () => {
    const fixedNowMs = 1_765_000_000_500;
    const signed = signMega2ServiceAssertion({
      secret: VALID_SECRET,
      kid: "k-2026-12",
      botId: "bot_123",
      botSlug: "orion.reviewer-1",
      delegatorUsername: "alice",
      grantId: "bgrant_456",
      effectiveScopes: ["code:read", "docs:write", "cl:collab_write", "channels:write"],
      effectivePathPrefixes: ["/apps/web", "/packages/core"],
      nowMs: fixedNowMs,
    });

    const parts = signed.token.split(".");
    expect(parts).toHaveLength(3);
    const [rawHeader, rawPayload, rawSig] = parts as [string, string, string];

    const header = decodePart<{ alg: string; typ: string; kid: string }>(rawHeader);
    expect(header).toEqual({ alg: "HS256", typ: "JWT", kid: "k-2026-12" });

    const payload = decodePart<{
      iss: string;
      aud: string;
      jti: string;
      iat: number;
      exp: number;
      bot_id: string;
      bot_slug: string;
      delegator_username: string;
      grant_id: string;
      scopes: string[];
      path_prefixes: string[];
    }>(rawPayload);

    expect(payload.iss).toBe("megaui");
    expect(payload.aud).toBe("mega2");
    expect(payload.jti).toBe(signed.jti);
    expect(payload.iat).toBe(1_765_000_000);
    expect(payload.exp).toBe(payload.iat + MEGA2_BOT_ASSERTION_TTL_SECONDS);
    expect(payload.bot_id).toBe("bot_123");
    expect(payload.bot_slug).toBe("orion.reviewer-1");
    expect(payload.delegator_username).toBe("alice");
    expect(payload.grant_id).toBe("bgrant_456");
    // Only Mega2 4-scope intersection survives (docs:write & channels:write stripped)
    expect(payload.scopes).toEqual(["code:read", "cl:collab_write"]);
    expect(payload.path_prefixes).toEqual(["/apps/web", "/packages/core"]);

    // Verify exact HMAC-SHA256 signature bytes match standard HS256
    const expectedSig = createHmac("sha256", Buffer.from(VALID_SECRET, "utf8"))
      .update(`${rawHeader}.${rawPayload}`, "utf8")
      .digest("base64url");
    expect(rawSig).toBe(expectedSig);
    expect(Buffer.byteLength(signed.token, "utf8")).toBeLessThanOrEqual(
      MEGA2_BOT_ASSERTION_MAX_BYTES,
    );
  });

  it("rejects empty Mega2 scope intersection, empty pathPrefixes, weak secret (<32B), and invalid DEP-SPB-06 bounds", () => {
    // Pure docs/channels scopes -> BotScopeDeniedError
    expect(() =>
      signMega2ServiceAssertion({
        secret: VALID_SECRET,
        kid: "v1",
        botId: "bot_1",
        botSlug: "docs-bot",
        delegatorUsername: "alice",
        grantId: "bgrant_1",
        effectiveScopes: ["docs:write", "channels:write"],
        effectivePathPrefixes: ["/apps/web"],
      }),
    ).toThrow(BotScopeDeniedError);

    // Empty pathPrefixes -> BotPathDeniedError
    expect(() =>
      signMega2ServiceAssertion({
        secret: VALID_SECRET,
        kid: "v1",
        botId: "bot_1",
        botSlug: "code-bot",
        delegatorUsername: "alice",
        grantId: "bgrant_1",
        effectiveScopes: ["code:read"],
        effectivePathPrefixes: [],
      }),
    ).toThrow(BotPathDeniedError);

    // Short secret (< 32 bytes) -> MegaBadRequestError
    expect(() =>
      signMega2ServiceAssertion({
        secret: "short-secret-31-bytes-123456789",
        kid: "v1",
        botId: "bot_1",
        botSlug: "code-bot",
        delegatorUsername: "alice",
        grantId: "bgrant_1",
        effectiveScopes: ["code:read"],
        effectivePathPrefixes: ["/"],
      }),
    ).toThrow(MegaBadRequestError);

    // Reserved anonymous delegator -> MegaBadRequestError
    expect(() =>
      signMega2ServiceAssertion({
        secret: VALID_SECRET,
        kid: "v1",
        botId: "bot_1",
        botSlug: "code-bot",
        delegatorUsername: "__anonymous__",
        grantId: "bgrant_1",
        effectiveScopes: ["code:read"],
        effectivePathPrefixes: ["/"],
      }),
    ).toThrow(MegaBadRequestError);

    // Identifier > 128 chars -> MegaBadRequestError
    expect(() =>
      signMega2ServiceAssertion({
        secret: VALID_SECRET,
        kid: "v1",
        botId: "b".repeat(129),
        botSlug: "code-bot",
        delegatorUsername: "alice",
        grantId: "bgrant_1",
        effectiveScopes: ["code:read"],
        effectivePathPrefixes: ["/"],
      }),
    ).toThrow(MegaBadRequestError);
  });
});
