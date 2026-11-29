import { describe, expect, it } from "vitest";

import { roleChangeRemovesLastAdmin } from "@/lib/system-admin/role";

describe("system admin role change", () => {
  it("blocks only a demotion of the last effective admin", () => {
    expect(roleChangeRemovesLastAdmin({ effectiveCount: 1, targetIsEffective: true, nextRole: "user" })).toBe(true);
    expect(roleChangeRemovesLastAdmin({ effectiveCount: 2, targetIsEffective: true, nextRole: "user" })).toBe(false);
    expect(roleChangeRemovesLastAdmin({ effectiveCount: 1, targetIsEffective: false, nextRole: "user" })).toBe(false);
    expect(roleChangeRemovesLastAdmin({ effectiveCount: 1, targetIsEffective: true, nextRole: "system_admin" })).toBe(false);
  });
});
