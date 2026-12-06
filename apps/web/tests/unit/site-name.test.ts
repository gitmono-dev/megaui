import { afterEach, describe, expect, it } from "vitest";

import { applySiteName, getSiteName } from "@/lib/site-name";

const ORIGINAL_SITE = process.env.MEGA_SITE_NAME;
const ORIGINAL_WORKSPACE = process.env.MEGA_WORKSPACE_NAME;

afterEach(() => {
  if (ORIGINAL_SITE === undefined) delete process.env.MEGA_SITE_NAME;
  else process.env.MEGA_SITE_NAME = ORIGINAL_SITE;
  if (ORIGINAL_WORKSPACE === undefined) delete process.env.MEGA_WORKSPACE_NAME;
  else process.env.MEGA_WORKSPACE_NAME = ORIGINAL_WORKSPACE;
  delete process.env.NEXT_PUBLIC_MEGA_SITE_NAME;
});

describe("site name", () => {
  it("defaults to Mega and leaves dictionary copy unchanged", () => {
    delete process.env.MEGA_SITE_NAME;
    delete process.env.MEGA_WORKSPACE_NAME;
    delete process.env.NEXT_PUBLIC_MEGA_SITE_NAME;
    expect(getSiteName()).toBe("Mega");
    expect(applySiteName("Mega - 工作台")).toBe("Mega - 工作台");
  });

  it("uses MEGA_SITE_NAME in titles and brand copy", () => {
    process.env.MEGA_SITE_NAME = "mega2";
    expect(getSiteName()).toBe("mega2");
    expect(applySiteName("Mega - 工作台")).toBe("mega2 - 工作台");
    expect(applySiteName("登录或进入你的 Mega 工作台。")).toBe("登录或进入你的 mega2 工作台。");
  });

  it("falls back to MEGA_WORKSPACE_NAME and supports explicit override in applySiteName", () => {
    delete process.env.MEGA_SITE_NAME;
    process.env.MEGA_WORKSPACE_NAME = "Acme Mono";
    expect(getSiteName()).toBe("Acme Mono");
    expect(applySiteName("Mega - Workspace")).toBe("Acme Mono - Workspace");
    expect(applySiteName("Mega - Workspace", "Custom Project")).toBe("Custom Project - Workspace");
  });
});
