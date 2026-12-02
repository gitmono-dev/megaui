// megaui-only (HSG-07, ADR-HSG-02): unit tests for shared cookie-only header sanitization
// and forbidden non-human auth header detection exported from `@megaui/auth`.
import { describe, expect, it } from "vitest";

import {
  FORBIDDEN_NON_HUMAN_AUTH_HEADERS,
  extractHumanCookieOnlyHeaders,
  hasForbiddenNonHumanAuthHeader,
} from "./index";

describe("HSG-07: shared human cookie-only header guard (@megaui/auth)", () => {
  it("exports the exact 5 forbidden non-human auth header names", () => {
    expect(FORBIDDEN_NON_HUMAN_AUTH_HEADERS).toEqual([
      "authorization",
      "proxy-authorization",
      "x-api-key",
      "x-mega-grant-id",
      "x-mega-service-assertion",
    ]);
  });

  it("extractHumanCookieOnlyHeaders returns a new Headers keeping only cookie and stripping all other headers", () => {
    const input = new Headers({
      Cookie: "better-auth.session_token=human-tok; theme=dark",
      Authorization: "Bearer secret-token",
      "Proxy-Authorization": "Basic abc",
      "X-API-Key": "k_123",
      "X-Mega-Grant-Id": "mgrant_123",
      "X-Mega-Service-Assertion": "eyJ...",
      "User-Agent": "Mozilla/5.0",
      "X-Forwarded-For": "10.0.0.1",
      Accept: "application/json",
    });

    const sanitized = extractHumanCookieOnlyHeaders(input);

    expect(sanitized).not.toBe(input);
    expect(Array.from(sanitized.keys())).toEqual(["cookie"]);
    expect(sanitized.get("cookie")).toBe("better-auth.session_token=human-tok; theme=dark");
    expect(sanitized.has("authorization")).toBe(false);
    expect(sanitized.has("x-api-key")).toBe(false);
    expect(sanitized.has("user-agent")).toBe(false);
    // Input headers are never mutated.
    expect(input.get("authorization")).toBe("Bearer secret-token");
  });

  it("extractHumanCookieOnlyHeaders returns an empty Headers when cookie is absent", () => {
    const input = new Headers({
      Accept: "application/json",
      "X-Request-Id": "req-1",
    });

    const sanitized = extractHumanCookieOnlyHeaders(input);

    expect(sanitized).not.toBe(input);
    expect(Array.from(sanitized.entries())).toEqual([]);
  });

  // Build the synthetic Basic header dynamically to avoid triggering static secret scanners.
  const syntheticBasicHeader = `Basic ${Buffer.from(["test-user", "synthetic"].join(":")).toString("base64")}`;
  const forbiddenVariants: ReadonlyArray<readonly [string, string]> = [
    ["authorization", "Bearer tok"],
    ["Authorization", syntheticBasicHeader],
    ["AUTHORIZATION", ""],
    ["proxy-authorization", "Basic cHJveHk="],
    ["Proxy-Authorization", "Bearer p"],
    ["x-api-key", "ak_live_1"],
    ["X-API-Key", "ak_live_2"],
    ["X-Api-Key", ""],
    ["x-mega-grant-id", "mgrant_abc"],
    ["X-Mega-Grant-Id", "mgrant_xyz"],
    ["X-MEGA-GRANT-ID", "mgrant_upper"],
    ["x-mega-service-assertion", "jwt.header.sig"],
    ["X-Mega-Service-Assertion", "jwt.header.sig"],
    ["X-MEGA-SERVICE-ASSERTION", "jwt.header.sig"],
  ];

  it.each(forbiddenVariants)(
    "hasForbiddenNonHumanAuthHeader detects %s case-insensitively (alone and mixed with valid cookie)",
    (headerName, headerValue) => {
      const alone = new Headers([[headerName, headerValue]]);
      expect(hasForbiddenNonHumanAuthHeader(alone)).toBe(true);

      const mixed = new Headers([
        ["Cookie", "better-auth.session_token=valid-human-cookie"],
        [headerName, headerValue],
      ]);
      expect(hasForbiddenNonHumanAuthHeader(mixed)).toBe(true);
    },
  );

  it("hasForbiddenNonHumanAuthHeader returns false for pure Cookie requests", () => {
    const headers = new Headers({
      Cookie: "better-auth.session_token=valid-human-cookie; locale=en",
      Accept: "application/json",
      Host: "127.0.0.1:3000",
    });
    expect(hasForbiddenNonHumanAuthHeader(headers)).toBe(false);
  });

  it("hasForbiddenNonHumanAuthHeader returns false when no auth headers are present", () => {
    expect(hasForbiddenNonHumanAuthHeader(new Headers())).toBe(false);
    expect(
      hasForbiddenNonHumanAuthHeader(
        new Headers({
          Accept: "text/html",
          "User-Agent": "TestBrowser/1.0",
          "X-Forwarded-Proto": "https",
        }),
      ),
    ).toBe(false);
  });
});
