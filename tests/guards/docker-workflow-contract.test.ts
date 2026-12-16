import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { beforeAll, describe, expect, it } from "vitest";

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

const images = ["megaui", "megaui-db-init", "megaui-collab"];
const refs = images.map((image, i) => `example/${image}@sha256:${String(i + 1).padStart(64, "0")}`);
const metadata = {
  repo: "gitmono-dev/megaui",
  workflow: ".github/workflows/docker.yml",
  ref: "v1.2.3",
  head_sha: "a".repeat(40),
  run_id: "123",
  run_attempt: "2",
};
const publish = docker.split("      - name: Publish multi-platform manifests\n")[1]?.split("\n      - name:")[0] ?? "";

function validReferences(text: string) {
  const lines = text.replace(/\n$/, "").split("\n");
  return lines.length === images.length && images.every((image, i) => {
    const prefix = `example/${image}@sha256:`;
    const line = lines[i] ?? "";
    return line.startsWith(prefix) && /^[0-9a-f]{64}$/.test(line.slice(prefix.length));
  });
}

function validMetadata(value: unknown) {
  return isDeepStrictEqual(value, metadata);
}

function runPublication(attempt: string, manifest = index) {
  const script = publish.split("        run: |\n")[1];
  if (!script) throw new Error("Missing publication script");
  const root = mkdtempSync(join(tmpdir(), "megaui-manifests-"));
  try {
    const jq = execFileSync("/bin/bash", ["-c", "command -v jq"], { encoding: "utf8" }).trim();
    symlinkSync(jq, join(root, "jq"));
    mkdirSync(join(root, "digests"));
    for (const image of images) {
      for (const hex of ["a", "b"]) writeFileSync(join(root, "digests", image + "_" + hex.repeat(64)), "");
    }
    // Only jq is on PATH. The Docker double never contacts a daemon or registry.
    const stub = `
      docker() {
        case "$1 $2 $3" in
          "buildx imagetools create")
            test "$4" = --metadata-file || return 1
            case "$5" in
              */megaui-index.json) n=1 ;;
              */megaui-db-init-index.json) n=2 ;;
              */megaui-collab-index.json) n=3 ;;
              *) return 1 ;;
            esac
            local output_file="$5"
            shift 5
            while [[ "$1" == --tag ]]; do shift 2; done
            test "$#" = 2 || return 1
            test "$1" = "example/$image@sha256:$AMD" || return 1
            test "$2" = "example/$image@sha256:$ARM" || return 1
            printf '{"containerimage.descriptor":{"digest":"sha256:%064d"}}' "$n" > "$output_file" ;;
          "buildx imagetools inspect")
            if [[ "$4" == --raw ]]; then
              test "$5" = "example/$image@sha256:$(printf '%064d' "$n")" || return 1
              printf '%s' "$INDEX"
            fi ;;
          *) return 1 ;;
        esac
      }
    `;
    execFileSync("/bin/bash", ["-eo", "pipefail", "-c", stub + script], {
      cwd: root,
      timeout: 5000,
      env: {
        PATH: root,
        RUNNER_TEMP: root,
        REGISTRY_NAMESPACE: "example",
        GITHUB_REPOSITORY: metadata.repo,
        REF_NAME: metadata.ref,
        GITHUB_SHA: metadata.head_sha,
        GITHUB_RUN_ID: metadata.run_id,
        GITHUB_RUN_ATTEMPT: attempt,
        AMD: "a".repeat(64),
        ARM: "b".repeat(64),
        INDEX: JSON.stringify(manifest),
      },
    });
    return {
      digests: readFileSync(join(root, "megaui-manifest-digests.txt"), "utf8"),
      metadata: JSON.parse(readFileSync(join(root, "megaui-manifest-metadata.json"), "utf8")),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const descriptor = (architecture: string, hex: string) => ({
  digest: "sha256:" + hex.repeat(64),
  size: 512,
  platform: { os: architecture === "unknown" ? "unknown" : "linux", architecture },
});
const amd = descriptor("amd64", "a");
const arm = descriptor("arm64", "b");
const index = {
  schemaVersion: 2,
  manifests: [arm, amd, descriptor("unknown", "c"), descriptor("unknown", "d")],
};

describe("multi-platform publication contract", () => {
  let output: ReturnType<typeof runPublication>;
  beforeAll(() => {
    output = runPublication(metadata.run_attempt);
  });

  it("exports exactly the three immutable image references", () => {
    expect(publish).toMatch(/^          REGISTRY_NAMESPACE: \$\{\{ vars\.DOCKER_USER \}\}$/m);
    expect(publish).toContain(`images=(${images.join(" ")})`);
    expect(publish).toContain('image_ref="$REGISTRY_NAMESPACE/$image"');
    expect(publish).toContain('manifests+=("${image_ref}@${digest}")');
    expect(publish).toContain(`printf '%s\\n' "\${manifests[@]}" > megaui-manifest-digests.txt`);
    expect(output.digests).toBe(refs.join("\n") + "\n");
    expect(validReferences(output.digests)).toBe(true);
  });

  it("uploads both files for the current attempt with all six metadata fields", () => {
    const upload = docker.split("      - name: Upload verified image references and release metadata\n")[1];
    expect(upload).toContain("uses: actions/upload-artifact@v4");
    expect(upload).toContain("name: megaui-manifest-digests-attempt-${{ github.run_attempt }}");
    expect(upload).toContain("megaui-manifest-digests.txt\n            megaui-manifest-metadata.json");
    expect(output.metadata).toEqual(metadata);
    expect(validMetadata(output.metadata)).toBe(true);
  });

  it("rejects a different registry namespace", () => {
    expect(validReferences(output.digests.replace("example/", "other/"))).toBe(false);
  });

  it("rejects an extra digest line", () => {
    expect(validReferences(output.digests + output.digests.split("\n")[0] + "\n")).toBe(false);
  });

  it("rejects metadata from a stale attempt", () => {
    const stale = runPublication("1").metadata;
    expect(stale).toEqual({ ...metadata, run_attempt: "1" });
    expect(validMetadata(stale)).toBe(false);
  });

  it("rejects multiple digests on one line", () => {
    expect(validReferences(output.digests.trimEnd() + "@sha256:" + "b".repeat(64))).toBe(false);
  });

  it("runs the workflow platform check against complete and malformed indexes", () => {
    const filter = publish.match(/imagetools inspect --raw [^\n]+\|\s+jq -e '([^']+)'/);
    if (!filter?.[1]) throw new Error("Missing platform check");
    const expression = filter[1];
    const check = (manifests: unknown[]) => spawnSync("jq", ["-e", expression], {
      input: JSON.stringify({ schemaVersion: 2, manifests }),
      encoding: "utf8",
      timeout: 5000,
    }).status;
    expect(check([arm, amd])).toBe(0);
    expect(check(index.manifests)).toBe(0);
    expect(() => runPublication("2", { ...index, manifests: [amd] })).toThrow(/Command failed/);
    for (const invalid of [[amd], [arm], [amd, amd, arm], [arm, amd, arm], [amd, { ...arm, size: 0 }]]) {
      expect(check(invalid)).toBe(1);
    }
    // A missing digest causes jq's test() to reject a non-string input.
    expect(check([amd, { platform: arm.platform }])).toBe(5);
  });
});
