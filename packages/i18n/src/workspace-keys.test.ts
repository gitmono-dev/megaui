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

describe("i18n workspace key symmetry", () => {
  it("keeps workspace keys strictly symmetric between zh-CN and en", () => {
    const zhKeys = collectKeys(zhCN.workspace as unknown as Record<string, unknown>);
    const enKeys = collectKeys(en.workspace as unknown as Record<string, unknown>);
    expect(zhKeys).toEqual(enKeys);
  });
});
