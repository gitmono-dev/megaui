import { describe, expect, it } from "vitest";

import { isEffectiveSystemAdmin } from "@/lib/system-admin/gate";

describe("system admin gate", () => {
  const now = new Date("2026-11-29T00:00:00Z");

  it("rejects admin, user, and null roles", () => {
    for (const role of ["admin", "user", null]) {
      expect(isEffectiveSystemAdmin({ role, banned: false, banExpires: null }, now)).toBe(false);
    }
  });

  it("accepts an unbanned system admin and an expired ban", () => {
    expect(isEffectiveSystemAdmin({ role: "system_admin", banned: false, banExpires: null }, now)).toBe(true);
    expect(isEffectiveSystemAdmin({
      role: "system_admin",
      banned: true,
      banExpires: new Date("2026-11-28T00:00:00Z"),
    }, now)).toBe(true);
  });

  it("rejects an active ban", () => {
    expect(isEffectiveSystemAdmin({ role: "system_admin", banned: true, banExpires: null }, now)).toBe(false);
    expect(isEffectiveSystemAdmin({
      role: "system_admin",
      banned: true,
      banExpires: new Date("2026-11-30T00:00:00Z"),
    }, now)).toBe(false);
  });
});
