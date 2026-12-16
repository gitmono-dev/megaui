import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const workflows = ".github/workflows";
const docker = readFileSync(join(workflows, "docker.yml"), "utf8");

describe("published web image collaboration URL", () => {
  it.each(["amd64", "arm64"])("leaves build_args empty for linux/%s", (arch) => {
    const entries = docker.split(/^          - platform: /m).slice(1);
    const web = entries.filter(
      (entry) => entry.startsWith(`linux/${arch}\n`) && /^            image: megaui$/m.test(entry),
    );
    expect(web).toHaveLength(1);
    expect(web[0]).toMatch(/^            build_args: ""$/m);
  });

  it.each(["README.zh.md", "README.md"])("documents the runtime URL in %s", (file) => {
    const published = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((line) => line.startsWith("- `${DOCKER_USER}/megaui`"));
    expect(published).toHaveLength(1);
    expect(published[0]).toContain("MEGA_COLLAB_BROWSER_URL");
    expect(published[0]).toContain("(docs/configuration.md)");
    expect(published[0]).not.toMatch(/(?:127\.0\.0\.1|localhost):7002/i);
  });

  it("keeps loopback collaboration endpoints out of every workflow", () => {
    const files = readdirSync(workflows).filter((name) => /\.ya?ml$/i.test(name));
    expect(files).toContain("docker.yml");
    for (const file of files) {
      const source = readFileSync(join(workflows, file), "utf8");
      expect(source, file).not.toMatch(/(?:127\.0\.0\.1|localhost):7002/i);
    }
  });
});
