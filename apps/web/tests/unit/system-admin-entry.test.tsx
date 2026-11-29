import { describe, expect, it } from "vitest";

import { showSystemAdminEntry } from "@/app/[lang]/workspace/admin/entry";

describe("system admin entry", () => {
  it("shows the link only for a system admin, even when the code probe is unavailable", () => {
    expect(showSystemAdminEntry({ systemAdmin: true, mega2CodeAdminStatus: "unavailable" })).toBe(true);
    expect(showSystemAdminEntry({ systemAdmin: true })).toBe(true);
    expect(showSystemAdminEntry({ systemAdmin: false, mega2CodeAdminStatus: "unavailable" })).toBe(false);
    expect(showSystemAdminEntry(undefined)).toBe(false);
  });
});
