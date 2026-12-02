import { beforeEach, describe, expect, it, vi } from "vitest";

import { FEISHU_LOGIN_PLUGIN_ID } from "./feishu-login/plugin";
import { FEISHU_LOGIN_OPERATION_POLICY_ID } from "./feishu-login/policy";
import {
  assertHumanOnlyAuthPlugins,
  BETTER_AUTH_ADMIN_PLUGIN_ID,
  HUMAN_ONLY_AUTH_PLUGIN_IDS,
  HUMAN_ONLY_AUTH_PLUGIN_VIOLATION,
  IDENTITY_WRITE_GUARD_PLUGIN_ID,
  resetHumanOnlyAuthPluginViolationLogForTests,
} from "./human-session-guard";

describe("assertHumanOnlyAuthPlugins (HSG-01)", () => {
  beforeEach(() => {
    resetHumanOnlyAuthPluginViolationLogForTests();
  });

  it("reuses the canonical plugin ID constants in the 4-item allowlist", () => {
    expect(IDENTITY_WRITE_GUARD_PLUGIN_ID).toBe("megaui-identity-write-guard");
    expect(HUMAN_ONLY_AUTH_PLUGIN_IDS).toEqual([
      FEISHU_LOGIN_OPERATION_POLICY_ID,
      IDENTITY_WRITE_GUARD_PLUGIN_ID,
      BETTER_AUTH_ADMIN_PLUGIN_ID,
      FEISHU_LOGIN_PLUGIN_ID,
    ]);
  });

  it("accepts all allowlisted human-only plugin combinations without logging", () => {
    const log = vi.fn();
    expect(() =>
      assertHumanOnlyAuthPlugins(
        [
          { id: IDENTITY_WRITE_GUARD_PLUGIN_ID },
          { id: BETTER_AUTH_ADMIN_PLUGIN_ID },
        ],
        { log },
      ),
    ).not.toThrow();
    expect(() =>
      assertHumanOnlyAuthPlugins(
        [
          { id: FEISHU_LOGIN_OPERATION_POLICY_ID },
          { id: IDENTITY_WRITE_GUARD_PLUGIN_ID },
          { id: BETTER_AUTH_ADMIN_PLUGIN_ID },
          { id: FEISHU_LOGIN_PLUGIN_ID },
        ],
        { log },
      ),
    ).not.toThrow();
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    "bearer",
    "jwt",
    "mcp",
    "oidc-provider",
    "api-key",
    "oauth-provider",
    "one-time-token",
    "multi-session",
    "anonymous",
    "device-authorization",
    "unknown-custom-plugin",
  ])("rejects disallowed plugin %s with stable violation log key", (disallowedId) => {
    const log = vi.fn();
    expect(() =>
      assertHumanOnlyAuthPlugins(
        [{ id: IDENTITY_WRITE_GUARD_PLUGIN_ID }, { id: disallowedId }],
        { log },
      ),
    ).toThrow(new RegExp(`${HUMAN_ONLY_AUTH_PLUGIN_VIOLATION}.*${disallowedId}`));
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION, [disallowedId]);
  });

  it("rejects malformed or missing plugin IDs fail-closed", () => {
    const log = vi.fn();
    expect(() => assertHumanOnlyAuthPlugins([{}], { log })).toThrow(
      HUMAN_ONLY_AUTH_PLUGIN_VIOLATION,
    );
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION, ["<missing-plugin-id>"]);
  });

  it("deduplicates violation logs in-process for identical violation signatures while still throwing", () => {
    const log = vi.fn();
    const call = () =>
      assertHumanOnlyAuthPlugins(
        [{ id: "jwt" }, { id: "bearer" }],
        { log },
      );

    expect(call).toThrow(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION);
    expect(call).toThrow(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION);
    expect(() =>
      assertHumanOnlyAuthPlugins([{ id: "bearer" }, { id: "jwt" }], { log }),
    ).toThrow(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION);

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION, ["bearer", "jwt"]);

    expect(() => assertHumanOnlyAuthPlugins([{ id: "api-key" }], { log })).toThrow(
      HUMAN_ONLY_AUTH_PLUGIN_VIOLATION,
    );
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenLastCalledWith(HUMAN_ONLY_AUTH_PLUGIN_VIOLATION, ["api-key"]);
  });
});
