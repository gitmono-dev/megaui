import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = join(__dirname, "../..");
const repoScript = join(repoRoot, "scripts/e2e-live-stack.sh");
const realNode = process.execPath;
const anonId = "a".repeat(64);

type Control = {
  endpoint: string;
  endpointFails: boolean;
  daemonFails: boolean;
  uuid: string;
  megaui: string;
  mega2: string;
  pgUser: string;
  pgPassword: string;
  pgPort: string;
  authSecret: string;
  collabToken: string;
  configMode: string;
  inventory: string;
  up: string;
  port19180: string;
  port17001: string;
  port17002: string;
  http19180: string;
  http17001: string;
  http17002: string;
  psql: string;
  pnpmExit: number;
  anon: boolean;
  imageExists: string;
  imageRm: string;
  residual: string;
  recheck: string;
};

type Call = { cmd: string; argv: string[]; env: Record<string, string>; stdin: string; stdout: string };
type RunResult = { status: number; stdout: string; stderr: string; calls: Call[]; elapsed: number; names: ReturnType<typeof runNames>; secretFiles: boolean };

function runNames(uuid: string) {
  const id = uuid.trim().toLowerCase();
  return {
    id,
    project: `rn45p-${id}`,
    network: `rn45n-${id}`,
    volume: `rn45v-${id}`,
    images: [
      `rn45i-mega2:${id}`,
      `rn45i-website-db-init:${id}`,
      `rn45i-megaui-collab:${id}`,
      `rn45i-website-next:${id}`,
    ],
  };
}

function pwdP(dir: string): string {
  const result = spawnSync("/bin/pwd", ["-P"], { cwd: dir, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || "pwd failed");
  return result.stdout.trim();
}

function writeExecutable(file: string, source: string) {
  writeFileSync(file, `#!${realNode}\n${source}`);
  chmodSync(file, 0o755);
}

function stubPrelude(cmd: string, control: string, log: string, state: string): string {
  return `
const fs = require("fs");
const CONTROL = ${JSON.stringify(control)};
const LOG = ${JSON.stringify(log)};
const STATE = ${JSON.stringify(state)};
const CMD = ${JSON.stringify(cmd)};
function readStdin() {
  if (CMD !== "node" && CMD !== "docker") return "";
  if (CMD === "docker") {
    const args = process.argv.slice(2);
    let compose = false;
    for (let i = 0; i < args.length; i++) if (args[i] === "compose") compose = true;
    if (!compose) return "";
  }
  try { return fs.readFileSync(0, "utf8"); } catch (e) { return ""; }
}
const stdin = readStdin();
function control() { return JSON.parse(fs.readFileSync(CONTROL, "utf8")); }
function loadState() {
  if (!fs.existsSync(STATE)) return { phase: "pre", removed: {}, volCount: {} };
  return JSON.parse(fs.readFileSync(STATE, "utf8"));
}
function saveState(state) { fs.writeFileSync(STATE, JSON.stringify(state)); }
function logCall(stdout) {
  fs.appendFileSync(LOG + "/calls.jsonl", JSON.stringify({ cmd: CMD, argv: process.argv.slice(2), env: process.env, stdin, stdout }) + "\\n");
}
function finish(stdout, code) {
  logCall(String(stdout));
  process.stdout.write(String(stdout));
  process.exit(code);
}
function hang() {
  require("child_process").spawnSync("/bin/sleep", ["30"]);
}
function namesOf(uuid) {
  const id = String(uuid).trim().toLowerCase();
  return {
    id: id,
    project: "rn45p-" + id,
    network: "rn45n-" + id,
    volume: "rn45v-" + id,
    images: [
      "rn45i-mega2:" + id,
      "rn45i-website-db-init:" + id,
      "rn45i-megaui-collab:" + id,
      "rn45i-website-next:" + id
    ],
    anon: ${JSON.stringify(anonId)}
  };
}
`;
}

function installStubs(bin: string, control: string, log: string, state: string) {
  mkdirSync(bin, { recursive: true });
  writeExecutable(join(bin, "sleep"), `${stubPrelude("sleep", control, log, state)}
require("child_process").spawnSync("/bin/sleep", process.argv.slice(2), { stdio: "inherit" });
finish("", 0);
`);
  writeExecutable(join(bin, "uuidgen"), `${stubPrelude("uuidgen", control, log, state)}
finish(String(control().uuid) + "\\n", 0);
`);
  writeExecutable(join(bin, "curl"), `${stubPrelude("curl", control, log, state)}
const c = control();
const url = process.argv[process.argv.length - 1] || "";
let mode = "ok";
if (url.indexOf("19180") >= 0) mode = c.http19180;
else if (url.indexOf("17001") >= 0) mode = c.http17001;
else if (url.indexOf("17002") >= 0) mode = c.http17002;
if (mode === "hang") hang();
if (mode === "fail") finish("", 22);
finish("ok\\n", 0);
`);
  writeExecutable(join(bin, "psql"), `${stubPrelude("psql", control, log, state)}
const c = control();
if (c.psql === "hang") hang();
let ident = "same-ident";
let db = "megaui";
if (c.psql === "bad-id") ident = "host-ident";
if (c.psql === "bad-db") db = "postgres";
finish(ident + "|" + db + "\\n", 0);
`);
  writeExecutable(join(bin, "pnpm"), `${stubPrelude("pnpm", control, log, state)}
finish("", Number(control().pnpmExit) || 0);
`);
  writeExecutable(join(bin, "node"), `${stubPrelude("node", control, log, state)}
const { spawnSync } = require("child_process");
const result = spawnSync(${JSON.stringify(realNode)}, process.argv.slice(2), { input: stdin, encoding: "utf8" });
const stdout = result.stdout || "";
logCall(stdout);
process.stdout.write(stdout);
process.stderr.write(result.stderr || "");
process.exit(result.status == null ? 1 : result.status);
`);
  writeExecutable(join(bin, "docker"), `${stubPrelude("docker", control, log, state)}
const c = control();
const n = namesOf(c.uuid);
const argv = process.argv.slice(2);
const joined = argv.join(" ");
function portObj(host, published, target) {
  const port = { published: String(published), target: target };
  if (host !== "omit") port.host_ip = host;
  return port;
}
function fullConfig() {
  const mode = c.configMode;
  const cfg = {
    name: n.project,
    services: {
      postgres: {
        environment: {
          POSTGRES_USER: c.pgUser,
          POSTGRES_PASSWORD: c.pgPassword,
          POSTGRES_DB: "megaui",
          POSTGRES_HOST_AUTH_METHOD: "trust"
        },
        ports: [portObj(mode === "bad-pg-port" ? "0.0.0.0" : "127.0.0.1", c.pgPort, 5432)]
      },
      redis: { ports: [portObj("127.0.0.1", "16379", 6379)] },
      rustfs: { ports: [portObj("127.0.0.1", "19000", 9000), portObj("127.0.0.1", "19001", 9001)] },
      mega2: {
        image: mode === "bad-image" ? "shared-image:latest" : n.images[0],
        build: { context: mode === "bad-context-mega2" ? c.megaui : c.mega2 },
        ports: [portObj("127.0.0.1", "19180", 8000)]
      },
      "website-db-init": {
        image: n.images[1],
        build: { context: mode === "bad-context-init" ? c.mega2 : c.megaui }
      },
      "megaui-collab": {
        image: n.images[2],
        build: { context: mode === "bad-context-collab" ? c.mega2 : c.megaui },
        environment: { MEGA_COLLAB_INTERNAL_TOKEN: c.collabToken },
        ports: [portObj("127.0.0.1", "17002", 7002)]
      },
      "website-next": {
        image: n.images[3],
        build: { context: mode === "bad-context-web" ? c.mega2 : c.megaui },
        environment: { BETTER_AUTH_SECRET: c.authSecret, MEGA_COLLAB_INTERNAL_TOKEN: c.collabToken },
        ports: [portObj(mode === "bad-other-port" ? "omit" : "127.0.0.1", "17001", 7001)]
      }
    },
    networks: { default: { name: mode === "bad-network" ? "shared-network" : n.network } },
    volumes: { "mega2-data": { name: mode === "bad-volume" ? "shared-volume" : n.volume } }
  };
  if (mode === "extra-build") cfg.services["git-cli"] = { image: "git-cli:local", build: { context: c.mega2 } };
  return JSON.stringify(cfg);
}
function inventory(kind) {
  if (c.inventory === "query-fail" && kind === "container") return finish("", 1);
  if (c.inventory === "filter-fail" && kind === "container") return finish("NOT-JSON\\n", 0);
  const label = "com.docker.compose.project=" + n.project;
  if (c.inventory === "name-" + kind) {
    if (kind === "container") return finish(JSON.stringify({ Names: n.project, Labels: "" }) + "\\n", 0);
    if (kind === "volume") return finish(JSON.stringify({ Name: n.volume, Labels: "" }) + "\\n", 0);
    if (kind === "network") return finish(JSON.stringify({ Name: n.network, Labels: "" }) + "\\n", 0);
    if (kind === "image") return finish(JSON.stringify({ Repository: "rn45i-mega2", Tag: n.id, Labels: "" }) + "\\n", 0);
  }
  if (c.inventory === "label-" + kind) {
    if (kind === "container") return finish(JSON.stringify({ Names: "unrelated-name", Labels: label }) + "\\n", 0);
    if (kind === "volume") return finish(JSON.stringify({ Name: "unrelated-volume", Labels: label }) + "\\n", 0);
    if (kind === "network") return finish(JSON.stringify({ Name: "unrelated-network", Labels: label }) + "\\n", 0);
    if (kind === "image") return finish(JSON.stringify({ Repository: "unrelated", Tag: "latest", Labels: label }) + "\\n", 0);
  }
  return finish("", 0);
}
if (argv[0] === "context" && argv[1] === "inspect") {
  if (c.endpointFails) finish("", 1);
  finish(String(c.endpoint) + "\\n", 0);
}
if (argv[0] === "info") {
  if (c.daemonFails) finish("", 1);
  finish("28.0.0\\n", 0);
}
if (argv[0] === "compose" && argv.indexOf("config") >= 0) finish(fullConfig(), 0);
if (argv[0] === "compose" && argv.indexOf("up") >= 0) {
  const state = loadState();
  state.phase = "up";
  saveState(state);
  if (c.up === "hang") hang();
  if (c.up === "fail") finish("", 1);
  finish("", 0);
}
if (argv[0] === "compose" && argv.indexOf("exec") >= 0) {
  let ident = "same-ident";
  let db = "megaui";
  if (c.psql === "bad-id") ident = "container-ident";
  if (c.psql === "bad-db") db = "postgres";
  finish(ident + "|" + db + "\\n", 0);
}
if (argv[0] === "compose" && argv.indexOf("down") >= 0) {
  const state = loadState();
  state.phase = "down";
  saveState(state);
  finish("", 0);
}
if (argv[0] === "container" && argv[1] === "ls") {
  const publish = argv.find((arg) => arg.indexOf("publish=") === 0);
  if (publish) {
    const port = publish.slice("publish=".length);
    const key = port === "19180" ? c.port19180 : port === "17001" ? c.port17001 : c.port17002;
    const project = key === "other" ? "other-project" : n.project;
    finish(JSON.stringify({ Names: project + "-svc-1", Labels: "com.docker.compose.project=" + project }) + "\\n", 0);
  }
  if (joined.indexOf("label=com.docker.compose.project") >= 0) {
    const state = loadState();
    if (state.phase === "down") {
      if (c.recheck === "query-fail") finish("", 1);
      if (c.recheck === "filter-fail") finish("NOT-JSON\\n", 0);
      if (c.residual === "container") {
        finish(JSON.stringify({ Names: "left-behind-container", Labels: "com.docker.compose.project=" + n.project }) + "\\n", 0);
      }
      finish("", 0);
    }
    if (c.anon) finish("cid-this-run\\n", 0);
    finish("", 0);
  }
  inventory("container");
}
if (argv[0] === "container" && argv[1] === "inspect") {
  finish(JSON.stringify([{ Type: "volume", Name: n.anon, Destination: "/data" }]), 0);
}
if (argv[0] === "volume" && argv[1] === "ls") {
  if (argv.indexOf("--filter") >= 0) {
    if (c.residual === "volume") finish(JSON.stringify({ Name: n.volume }) + "\\n", 0);
    finish("", 0);
  }
  inventory("volume");
}
if (argv[0] === "network" && argv[1] === "ls") {
  if (argv.indexOf("--filter") >= 0) {
    if (c.residual === "network") finish(JSON.stringify({ Name: n.network }) + "\\n", 0);
    finish("", 0);
  }
  inventory("network");
}
if (argv[0] === "image" && argv[1] === "ls") inventory("image");
if (argv[0] === "volume" && argv[1] === "inspect") {
  const id = argv[argv.length - 1];
  const state = loadState();
  state.volCount[id] = (state.volCount[id] || 0) + 1;
  saveState(state);
  if (state.volCount[id] === 1) finish("[]", 0);
  if (c.residual === "anon") finish("[]", 0);
  finish("", 1);
}
if (argv[0] === "volume" && argv[1] === "rm") finish("", 0);
if (argv[0] === "image" && argv[1] === "inspect") {
  const image = argv[argv.length - 1];
  const partialMissing = c.imageExists === "partial" && image !== n.images[0] && image !== n.images[1];
  if (partialMissing) finish("", 1);
  const state = loadState();
  if (state.removed[image]) {
    if (c.residual === "image" && image === n.images[0]) finish("present\\n", 0);
    finish("", 1);
  }
  finish("present\\n", 0);
}
if (argv[0] === "image" && argv[1] === "rm") {
  const image = argv[argv.length - 1];
  if (c.imageRm === "fail" && image === n.images[0]) finish("", 1);
  const state = loadState();
  state.removed[image] = true;
  saveState(state);
  finish("", 0);
}
finish("", 0);
`);
}

function run(partial: Partial<Control> & { args?: string[] } = {}): RunResult {
  const parent = mkdtempSync(join(tmpdir(), "rn45-"));
  const megaui = join(parent, "megaui");
  const mega2 = join(parent, "mega2");
  const log = join(parent, "log");
  const tmp = join(parent, "tmp");
  const bin = join(parent, "bin");
  mkdirSync(join(megaui, "scripts"), { recursive: true });
  mkdirSync(join(mega2, "docker"), { recursive: true });
  mkdirSync(log, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(megaui, "scripts/e2e-live-stack.sh"), readFileSync(repoScript));
  chmodSync(join(megaui, "scripts/e2e-live-stack.sh"), 0o755);
  writeFileSync(join(mega2, "docker/docker-compose.test.yml"), "name: placeholder\nservices:\n  postgres:\n    image: postgres:18\n");
  const megauiPhys = pwdP(megaui);
  const mega2Phys = pwdP(mega2);
  const controlPath = join(log, "control.json");
  const statePath = join(log, "state.json");
  const control: Control = {
    endpoint: "unix:///var/run/docker.sock",
    endpointFails: false,
    daemonFails: false,
    uuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    megaui: megauiPhys,
    mega2: mega2Phys,
    pgUser: "rn45user",
    pgPassword: "rn45-pw-9f3c",
    pgPort: "15432",
    authSecret: "rn45-auth-9f3c",
    collabToken: "rn45-collab-9f3c",
    configMode: "ok",
    inventory: "ok",
    up: "ok",
    port19180: "self",
    port17001: "self",
    port17002: "self",
    http19180: "ok",
    http17001: "ok",
    http17002: "ok",
    psql: "ok",
    pnpmExit: 0,
    anon: true,
    imageExists: "all",
    imageRm: "ok",
    residual: "none",
    recheck: "ok",
    ...partial,
  };
  writeFileSync(controlPath, JSON.stringify(control));
  installStubs(bin, controlPath, log, statePath);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: bin,
    TMPDIR: tmp,
    RN45_UP_TIMEOUT: "1",
    RN45_HTTP_TIMEOUT: "1",
    RN45_PSQL_TIMEOUT: "1",
  };
  delete env.DOCKER_HOST;
  delete env.DOCKER_CONTEXT;
  const args = partial.args ?? ["apps/web/tests/e2e/sample.spec.ts"];
  const started = Date.now();
  const result = spawnSync("/bin/bash", [join(megaui, "scripts/e2e-live-stack.sh"), ...args], {
    cwd: megaui,
    encoding: "utf8",
    input: "",
    timeout: 25000,
    env,
  });
  const calls = existsSync(join(log, "calls.jsonl"))
    ? readFileSync(join(log, "calls.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Call)
    : [];
  const markers = ["rn45-pw-9f3c", "rn45-auth-9f3c", "rn45-collab-9f3c"];
  const packed: RunResult = {
    status: result.status == null ? 124 : result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    calls,
    elapsed: Date.now() - started,
    names: runNames(control.uuid),
    secretFiles: filesHave(megaui, markers) || filesHave(tmp, markers),
  };
  rmSync(parent, { recursive: true, force: true });
  return packed;
}

function isDelete(argv: string[]): boolean {
  return argv.includes("down") || argv.includes("rm") || argv.includes("rmi");
}

function noLaunch(result: RunResult) {
  expect(result.status, result.stderr).not.toBe(0);
  expect(result.calls.some((call) => call.cmd === "docker" && call.argv.includes("up"))).toBe(false);
  expect(result.calls.some((call) => call.cmd === "docker" && isDelete(call.argv))).toBe(false);
  expect(result.calls.some((call) => call.cmd === "pnpm")).toBe(false);
}

function composeCalls(result: RunResult, config: boolean): Call[] {
  return result.calls.filter((call) => call.cmd === "docker" && call.argv[0] === "compose" && call.argv.includes("config") === config);
}

function composeFiles(argv: string[]): string[] {
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-f" || arg === "--file") files.push(argv[++i]);
    else if (arg.startsWith("--file=")) files.push(arg.slice("--file=".length));
    else if (arg.startsWith("-f=")) files.push(arg.slice(3));
  }
  return files;
}

function endpointOverride(argv: string[]): boolean {
  const commands = new Set(["context", "info", "compose", "container", "volume", "network", "image"]);
  for (const arg of argv) {
    if (commands.has(arg)) return false;
    if (arg === "-c" || arg === "--context" || arg === "-H" || arg === "--host") return true;
    if (/^(-H=|--host=|--context=|-c=)/.test(arg)) return true;
  }
  return false;
}

function filesHave(dir: string, needles: string[]): boolean {
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    if (!current || !existsSync(current)) continue;
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      const info = statSync(path);
      if (info.isDirectory()) stack.push(path);
      else if (needles.some((needle) => readFileSync(path, "utf8").includes(needle))) return true;
    }
  }
  return false;
}

function secretsOf(result: RunResult): string[] {
  return ["rn45-pw-9f3c", "rn45-auth-9f3c", "rn45-collab-9f3c"];
}

function assertSecretsHidden(result: RunResult) {
  const secrets = secretsOf(result);
  expect(result.secretFiles).toBe(false);
  expect(secrets.some((secret) => result.stdout.includes(secret) || result.stderr.includes(secret))).toBe(false);
  for (const call of result.calls) {
    expect(call.argv.join("\n").includes("rn45-pw-9f3c") || call.argv.join("\n").includes("rn45-auth-9f3c") || call.argv.join("\n").includes("rn45-collab-9f3c")).toBe(false);
    if (call.cmd !== "pnpm") {
      const values = Object.values(call.env).join("\n");
      expect(secrets.some((secret) => values.includes(secret))).toBe(false);
    }
  }
}

function stripSingleQuotes(source: string): string {
  let out = "";
  for (let i = 0; i < source.length; i++) {
    if (source[i] !== "'") {
      out += source[i];
      continue;
    }
    i += 1;
    while (i < source.length && source[i] !== "'") i += 1;
    out += " ";
  }
  return out;
}

function stripComments(source: string): string {
  let out = "";
  let quote = "";
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      out += char;
      if (char === quote && source[i - 1] !== "\\") quote = "";
      continue;
    }
    if (char === "\"" ) {
      quote = char;
      out += char;
      continue;
    }
    if (char === "#") {
      while (i < source.length && source[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    out += char;
  }
  return out;
}

function shellViolations(source: string): string[] {
  const visible = stripComments(stripSingleQuotes(source));
  const hits: string[] = [];
  if (visible.includes("<<<") || visible.includes("<<")) hits.push("here-doc");
  const redirects = visible.replace(/\d*>&+\d+/g, "").replace(/\d*>\/dev\/null/g, "");
  if (redirects.includes(">")) hits.push("redirect");
  if (/\btee\b|\bmktemp\b/.test(visible)) hits.push("writer");
  if (/(?:^|[|;&`(]|&&|\|\|)\s*(?:\/bin\/|\/usr\/bin\/|\/sbin\/|\/usr\/local\/bin\/|\.\/|\.\.\/)/m.test(visible)) hits.push("path-command");
  if (/command\s+-p\b|env\s+-P\b|PATH=(?:"|')?(?:\/usr|\/bin)/.test(visible)) hits.push("path-reset");
  return hits;
}

describe("RN-45 live stack runner", () => {
  it("RN-45-01 refuses an unsafe precondition without starting, deleting, or running specs", () => {
    const scenarios: Array<Partial<Control>> = [
      { endpoint: "tcp://127.0.0.1:2375" },
      { endpointFails: true },
      { daemonFails: true },
      { uuid: "not-a-uuid" },
      { configMode: "bad-image" },
      { configMode: "bad-network" },
      { configMode: "bad-volume" },
      { configMode: "bad-pg-port" },
      { configMode: "bad-other-port" },
      { configMode: "bad-context-mega2" },
      { configMode: "bad-context-init" },
      { configMode: "bad-context-collab" },
      { configMode: "bad-context-web" },
      { configMode: "extra-build" },
      { inventory: "name-container" },
      { inventory: "label-container" },
      { inventory: "name-volume" },
      { inventory: "label-volume" },
      { inventory: "name-network" },
      { inventory: "label-network" },
      { inventory: "name-image" },
      { inventory: "label-image" },
      { inventory: "query-fail" },
      { inventory: "filter-fail" },
    ];
    expect(scenarios).toHaveLength(24);
    for (const scenario of scenarios) {
      noLaunch(run(scenario));
    }
  }, 180000);

  it("RN-45-02 locks the docker endpoint after it is queried", () => {
    for (const scenario of [{}, { up: "fail" }]) {
      const result = run(scenario);
      const docker = result.calls.filter((call) => call.cmd === "docker");
      const query = docker.findIndex((call) => call.argv[0] === "context" && call.argv[1] === "inspect");
      expect(query).toBeGreaterThanOrEqual(0);
      const later = docker.slice(query + 1);
      expect(later.length).toBeGreaterThan(0);
      for (const call of later) {
        expect(call.env.DOCKER_HOST).toBe("unix:///var/run/docker.sock");
        expect(call.env.DOCKER_CONTEXT).toBeUndefined();
        expect(endpointOverride(call.argv)).toBe(false);
      }
    }
  }, 60000);

  it("RN-45-03 derives distinct lowercase names from each uuid", () => {
    const first = run({ uuid: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE" });
    const second = run({ uuid: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    expect(first.status, first.stderr).toBe(0);
    expect(second.status, second.stderr).toBe(0);
    const take = (result: RunResult) => {
      const config = composeCalls(result, true)[0];
      const body = JSON.parse(config.stdout);
      return [
        body.name,
        body.networks.default.name,
        body.services.mega2.image,
        body.services["website-db-init"].image,
        body.services["megaui-collab"].image,
        body.services["website-next"].image,
      ] as string[];
    };
    const left = take(first);
    const right = take(second);
    for (const name of left) expect(name).toContain(first.names.id);
    for (const name of right) expect(name).toContain(second.names.id);
    for (let i = 0; i < 6; i++) expect(left[i]).not.toBe(right[i]);
    expect(new Set(left.slice(2)).size).toBe(4);
    expect(new Set(right.slice(2)).size).toBe(4);
    expect(first.calls.some((call) => call.argv.includes("-p") && call.argv[call.argv.indexOf("-p") + 1] === first.names.project)).toBe(true);
  }, 60000);

  it("RN-45-04 parses one private compose config and keeps secrets off the host", () => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    const config = composeCalls(result, true);
    const later = composeCalls(result, false);
    expect(config).toHaveLength(1);
    for (const call of [...config, ...later]) {
      expect(call.argv.includes("--profile") && call.argv.includes("app") && call.argv.includes("web")).toBe(true);
    }
    for (const call of later) {
      const dir = call.argv[call.argv.indexOf("--project-directory") + 1];
      expect(dir.endsWith("/docker")).toBe(true);
      expect(composeFiles(call.argv)).toEqual(["-"]);
    }
    const stdin = later.map((call) => call.stdin);
    expect(new Set(stdin).size).toBe(1);
    const body = JSON.parse(config[0].stdout);
    expect(Object.keys(body.services).filter((name) => body.services[name].build).sort()).toEqual(["mega2", "megaui-collab", "website-db-init", "website-next"]);
    expect(body.services.mega2.build.context.endsWith("/mega2")).toBe(true);
    expect(body.services["website-next"].build.context.endsWith("/megaui")).toBe(true);
    expect(body.services.mega2.image).toBe(result.names.images[0]);
    expect(body.services["website-db-init"].image).toBe(result.names.images[1]);
    expect(body.services["megaui-collab"].image).toBe(result.names.images[2]);
    expect(body.services["website-next"].image).toBe(result.names.images[3]);
    expect(body.services.mega2.build.context).not.toBe(body.services["website-next"].build.context);
    expect(body.services.postgres.environment.POSTGRES_HOST_AUTH_METHOD).toBe("trust");
    expect(body.services.postgres.ports.every((port: { host_ip?: string }) => port.host_ip === "127.0.0.1")).toBe(true);
    for (const name of ["redis", "rustfs", "mega2", "megaui-collab", "website-next"]) {
      expect(body.services[name].ports.every((port: { host_ip?: string }) => port.host_ip === "127.0.0.1")).toBe(true);
    }
    expect(stdin[0]).toContain("POSTGRES_HOST_AUTH_METHOD");
    expect(stdin[0]).toContain("127.0.0.1");
    assertSecretsHidden(result);
    const source = readFileSync(repoScript, "utf8");
    expect(shellViolations(source)).toEqual([]);
    expect(shellViolations("#!/bin/bash\n/usr/bin/true\n")).toContain("path-command");
    expect(body.services["website-db-init"].build.context).toBe(body.services["megaui-collab"].build.context);
    expect(body.services["website-next"].build.context).toBe(body.services["website-db-init"].build.context);
  }, 60000);

  it("RN-45-05 does not run specs when startup or probes fail", () => {
    const scenarios: Array<Partial<Control>> = [
      { port19180: "other" },
      { port17001: "other" },
      { port17002: "other" },
      { http19180: "fail" },
      { http17001: "fail" },
      { http17002: "fail" },
      { up: "hang" },
      { http19180: "hang" },
      { psql: "bad-id" },
      { psql: "bad-db" },
      { up: "fail" },
      { psql: "hang" },
    ];
    expect(scenarios).toHaveLength(12);
    for (const scenario of scenarios) {
      const result = run(scenario);
      expect(result.status, result.stderr).not.toBe(0);
      expect(result.elapsed).toBeLessThan(15000);
      expect(result.calls.some((call) => call.cmd === "pnpm")).toBe(false);
      expect(result.calls.some((call) => call.cmd === "docker" && call.argv.includes("down"))).toBe(true);
    }
  }, 180000);

  it("RN-45-06 passes the spec and stack secrets only to pnpm", () => {
    const spec = "apps/web/tests/e2e/my spec.spec.ts";
    const result = run({ args: [spec, "-g", "RN-45-06"] });
    expect(result.status, result.stderr).toBe(0);
    const pnpm = result.calls.filter((call) => call.cmd === "pnpm");
    expect(pnpm).toHaveLength(1);
    expect(pnpm[0].argv.slice(0, 4)).toEqual(["exec", "playwright", "test", spec]);
    expect(pnpm[0].argv.slice(4)).toEqual(["-g", "RN-45-06"]);
    const env = pnpm[0].env;
    expect(env.E2E_BASE_URL).toBe("http://127.0.0.1:17001");
    expect(env.E2E_SKIP_WEBSERVER).toBe("1");
    expect(env.BETTER_AUTH_URL).toBe("http://127.0.0.1:17001");
    expect(env.EMAIL_PROVIDER).toBe("test");
    expect(env.EMAIL_DEFAULT_FROM).toBe("noreply@mega2-it.test");
    expect(env.AUTH_MODE).toBe("legacy");
    expect(env.AUTH_PROVIDER).toBe("local");
    expect(env.MEGA2_PUBLIC_BASE_URL).toBe("http://127.0.0.1:19180");
    expect(env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL).toBe("ws://127.0.0.1:17002");
    const psql = result.calls.find((call) => call.cmd === "psql");
    expect(psql?.argv[psql.argv.indexOf("-U") + 1]).toBe("rn45user");
    const url = new URL(env.DATABASE_URL);
    expect(decodeURIComponent(url.username)).toBe("rn45user");
    expect(decodeURIComponent(url.password)).toBe("rn45-pw-9f3c");
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.port).toBe("15432");
    expect(url.pathname).toBe("/megaui");
    expect(env.BETTER_AUTH_SECRET).toBe("rn45-auth-9f3c");
    expect(env.MEGA_COLLAB_INTERNAL_TOKEN).toBe("rn45-collab-9f3c");
    assertSecretsHidden(result);
  }, 60000);

  it("RN-45-07 deletes only the resources this run created", () => {
    const paths: Array<Partial<Control>> = [
      { pnpmExit: 0 },
      { pnpmExit: 1 },
      { up: "fail" },
      { http19180: "fail" },
    ];
    for (const scenario of paths) {
      const result = run(scenario);
      const names = result.names;
      const deletes = result.calls.filter((call) => call.cmd === "docker" && isDelete(call.argv));
      const down = deletes.filter((call) => call.argv.includes("down"));
      const volumeRm = deletes.filter((call) => call.argv[0] === "volume" && call.argv[1] === "rm");
      const imageRm = deletes.filter((call) => call.argv[0] === "image" && call.argv[1] === "rm");
      expect(down).toHaveLength(1);
      expect(down[0].argv).toContain("-v");
      expect(volumeRm.map((call) => call.argv[2])).toEqual([anonId]);
      expect(imageRm.map((call) => call.argv[2]).sort()).toEqual([...names.images].sort());
      expect(deletes).toHaveLength(1 + 1 + names.images.length);
      const configStdout = composeCalls(result, true)[0].stdout.trim();
      expect(down[0].stdin).toBe(`${configStdout}\n`);
    }
  }, 120000);

  it("RN-45-08 preserves the original failure and reports cleanup problems without secrets", () => {
    const exited = run({ pnpmExit: 7, imageRm: "fail" });
    expect(exited.status).toBe(7);
    const upFailed = run({ up: "fail" });
    const probeFailed = run({ http19180: "fail" });
    expect(upFailed.status).not.toBe(0);
    expect(probeFailed.status).not.toBe(0);
    const rmFailed = run({ imageRm: "fail" });
    expect(rmFailed.status).not.toBe(0);
    expect(rmFailed.stderr).toContain("cleanup failed: image");
    const residuals: Array<[Partial<Control>, string]> = [
      [{ residual: "container" }, "residual container"],
      [{ residual: "network" }, "residual network"],
      [{ residual: "volume" }, "residual volume"],
      [{ residual: "anon" }, "residual anonymous-volume"],
      [{ residual: "image" }, "residual image"],
      [{ recheck: "query-fail" }, "recheck query failed"],
      [{ recheck: "filter-fail" }, "recheck filter failed"],
    ];
    expect(residuals).toHaveLength(7);
    for (const [scenario, marker] of residuals) {
      const result = run(scenario);
      expect(result.status, result.stderr).not.toBe(0);
      expect(result.stderr).toContain(marker);
    }
    const partial = run({ up: "fail", imageExists: "partial" });
    expect(partial.status).not.toBe(0);
    expect(partial.stderr).not.toContain(`cleanup failed: image ${partial.names.images[2]}`);
    expect(partial.stderr).not.toContain(`cleanup failed: image ${partial.names.images[3]}`);
    expect(run().status).toBe(0);
    for (const scenario of [{ up: "fail" }, { http19180: "fail" }, { imageRm: "fail" }]) {
      assertSecretsHidden(run(scenario));
    }
  }, 180000);
});
