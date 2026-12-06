// BOT-05: Assert symmetrical zh-CN / en i18n keys for all Bot admin / grant / attribution namespaces.
import { describe, expect, it } from "vitest";
import { en } from "./locales/en";
import { zhCN } from "./locales/zh-CN";

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj).sort(([a], [b]) => a.localeCompare(b))) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

describe("i18n Bot key symmetry (BOT-05)", () => {
  it("keeps workspace.admin.bots keys strictly symmetric between zh-CN and en", () => {
    const zhKeys = collectKeys(zhCN.workspace.admin.bots as unknown as Record<string, unknown>);
    const enKeys = collectKeys(en.workspace.admin.bots as unknown as Record<string, unknown>);
    expect(zhKeys.length).toBeGreaterThan(0);
    expect(zhKeys).toEqual(enKeys);
  });

  it("keeps workspace.settings.botGrants & nav.botGrants keys strictly symmetric between zh-CN and en", () => {
    expect(typeof zhCN.workspace.settings.nav.botGrants).toBe("string");
    expect(typeof en.workspace.settings.nav.botGrants).toBe("string");
    const zhKeys = collectKeys(zhCN.workspace.settings.botGrants as unknown as Record<string, unknown>);
    const enKeys = collectKeys(en.workspace.settings.botGrants as unknown as Record<string, unknown>);
    expect(zhKeys.length).toBeGreaterThan(0);
    expect(zhKeys).toEqual(enKeys);
  });
});
