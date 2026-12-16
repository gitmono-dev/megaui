import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

import { describe, expect, it } from "vitest";

const samples = ["env.example", ".env.test.example"];

function verifyEnvRules(root: string) {
  const rules = verifyFile(join(root, ".dockerignore"));
  for (const app of ["apps/web", "apps/collab-server"]) {
    const file = join(root, app, "Dockerfile.dockerignore");
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (!entry) continue;
    if (!entry.isFile()) throw new Error("Expected a regular ignore file: " + file);
    verifyFile(file);
  }
  return rules;
}

function verifyFile(file: string) {
  const rules = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => line.trim());
  // Keep the exclusion last except for the two root samples. A later
  // negation could otherwise bring a nested secret back into COPY.
  const expected = ["**/.env*", ...samples.map((name) => "!" + name)];
  const tail = rules.slice(-expected.length);
  if (expected.some((rule, i) => tail[i] !== rule)) {
    throw new Error("Missing or overridden recursive .env exclusion in " + file);
  }
  return tail;
}

describe("Docker build context environment policy", () => {
  it.each([
    [".env", false],
    [".env.local", false],
    ["apps/web/.env.production", false],
    ["packages/auth/.env.local", false],
    ["apps/web/.env.test.example", false],
    ["env.example", true],
    [".env.test.example", true],
  ] as const)("checks the final rules for %s", (file, included) => {
    const rules = verifyEnvRules(process.cwd());
    const last = rules.findLast((rule) => posix.matchesGlob(file, rule.replace(/^!/, "")));
    expect(last?.startsWith("!")).toBe(included);
  });

  describe.each(["apps/web", "apps/collab-server"])("%s/Dockerfile.dockerignore", (app) => {
    it.each(["absent", "equivalent", "unsafe"])("checks the %s override", (mode) => {
      const root = mkdtempSync(join(tmpdir(), "megaui-dockerignore-"));
      try {
        const rules = readFileSync(".dockerignore", "utf8");
        writeFileSync(join(root, ".dockerignore"), rules);
        mkdirSync(join(root, app), { recursive: true });
        const override = join(root, app, "Dockerfile.dockerignore");
        if (mode === "unsafe") {
          writeFileSync(override, rules + "\n!" + app + "/.env.production\n");
          expect(() => verifyEnvRules(root)).toThrow("overridden recursive .env exclusion");
        } else {
          if (mode === "equivalent") writeFileSync(override, "cache/\n" + rules);
          expect(() => verifyEnvRules(root)).not.toThrow();
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  it("preserves existing local files when an unsafe override fails verification", () => {
    const root = mkdtempSync(join(tmpdir(), "megaui-dockerignore-"));
    try {
      mkdirSync(join(root, "apps/web"), { recursive: true });
      const files = new Map([
        [".env.local", Buffer.from("LOCAL=dummy\r\n")],
        ["apps/web/.env.production", Buffer.from("NESTED=dummy\n")],
      ]);
      for (const [path, bytes] of files) writeFileSync(join(root, path), bytes);
      const rules = readFileSync(".dockerignore", "utf8");
      writeFileSync(join(root, ".dockerignore"), rules + "\n!apps/web/.env.production\n");
      expect(() => verifyEnvRules(root)).toThrow("overridden recursive .env exclusion");
      for (const [path, bytes] of files) expect(readFileSync(join(root, path))).toEqual(bytes);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
