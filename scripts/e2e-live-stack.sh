#!/usr/bin/env bash
# One private live-tier stack per invocation. Deletes only what this run created.
set -euo pipefail

js='
const fs = require("fs");
const mode = process.argv[1];

function stdin() {
  return fs.readFileSync(0, "utf8");
}

function isUuid(value) {
  if (value.length !== 36) return false;
  const parts = value.split("-");
  if (parts.length !== 5) return false;
  const sizes = [8, 4, 4, 4, 12];
  for (let i = 0; i < 5; i++) {
    if (parts[i].length !== sizes[i]) return false;
    for (let j = 0; j < parts[i].length; j++) {
      const c = parts[i].charCodeAt(j);
      const hex = (c >= 48 && c <= 57) || (c >= 97 && c <= 102);
      if (!hex) return false;
    }
  }
  return true;
}

function isHex64(value) {
  if (value.length !== 64) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    const hex = (c >= 48 && c <= 57) || (c >= 97 && c <= 102);
    if (!hex) return false;
  }
  return true;
}

function envOf(env, key) {
  if (!env) return "";
  if (Array.isArray(env)) {
    const prefix = key + "=";
    for (let i = 0; i < env.length; i++) {
      const item = String(env[i]);
      if (item.indexOf(prefix) === 0) return item.slice(prefix.length);
    }
    return "";
  }
  if (Object.prototype.toString.call(env) === "[object Object]") {
    if (env[key] == null) return "";
    return String(env[key]);
  }
  return "";
}

function hasProject(labels, project) {
  const text = typeof labels === "string" ? labels : JSON.stringify(labels == null ? "" : labels);
  const key = "com.docker.compose.project=" + project;
  let from = 0;
  while (from < text.length) {
    const at = text.indexOf(key, from);
    if (at < 0) break;
    const after = text.charAt(at + key.length);
    if (after === "" || after === "," || after === " " || after === "\"" || after === "\n") return true;
    from = at + key.length;
  }
  const jsonKey = "\"com.docker.compose.project\":\"" + project + "\"";
  return text.indexOf(jsonKey) >= 0;
}

function runNames(uuid) {
  return {
    project: "rn45p-" + uuid,
    network: "rn45n-" + uuid,
    volume: "rn45v-" + uuid,
    images: [
      ["mega2", "rn45i-mega2:" + uuid],
      ["website-db-init", "rn45i-website-db-init:" + uuid],
      ["megaui-collab", "rn45i-megaui-collab:" + uuid],
      ["website-next", "rn45i-website-next:" + uuid]
    ]
  };
}

function hostIp(port) {
  if (typeof port === "string") {
    const bits = port.split(":");
    if (bits.length >= 3) return bits[0];
    return "";
  }
  if (port && typeof port === "object") {
    if (port.host_ip == null || String(port.host_ip) === "") return "";
    return String(port.host_ip);
  }
  return "";
}

function publishedPort(port) {
  if (typeof port === "string") {
    const bits = port.split(":");
    if (bits.length >= 3) return bits[1];
    if (bits.length === 2) return bits[0];
    return "";
  }
  if (port && typeof port === "object" && port.published != null) return String(port.published);
  return "";
}

function reject(token) {
  process.stdout.write(token);
  process.exit(2);
}

if (mode === "lower") {
  const raw = stdin().trim().toLowerCase();
  if (!isUuid(raw)) process.exit(2);
  process.stdout.write(raw);
  process.exit(0);
}

if (mode === "override") {
  const uuid = process.argv[2];
  const megaui = process.argv[3];
  const mega2 = process.argv[4];
  const n = runNames(uuid);
  const imageOf = {};
  for (let i = 0; i < n.images.length; i++) imageOf[n.images[i][0]] = n.images[i][1];
  const doc = {
    name: n.project,
    services: {
      postgres: { environment: { POSTGRES_HOST_AUTH_METHOD: "trust" } },
      mega2: { image: imageOf.mega2, build: { context: mega2 } },
      "website-db-init": { image: imageOf["website-db-init"], build: { context: megaui } },
      "megaui-collab": { image: imageOf["megaui-collab"], build: { context: megaui } },
      "website-next": { image: imageOf["website-next"], build: { context: megaui } }
    },
    networks: { default: { name: n.network } },
    volumes: { "mega2-data": { name: n.volume } }
  };
  process.stdout.write(JSON.stringify(doc));
  process.exit(0);
}

if (mode === "validate") {
  const uuid = process.argv[2];
  const megaui = process.argv[3];
  const mega2 = process.argv[4];
  const n = runNames(uuid);
  let cfg;
  try { cfg = JSON.parse(stdin()); }
  catch (err) { reject("bad-json"); }
  if (!cfg || cfg.name !== n.project) reject("bad-project");
  const services = cfg.services || {};
  const buildNames = [];
  const keys = Object.keys(services);
  for (let i = 0; i < keys.length; i++) {
    if (services[keys[i]] && services[keys[i]].build) buildNames.push(keys[i]);
  }
  buildNames.sort();
  const expectedBuild = ["mega2", "megaui-collab", "website-db-init", "website-next"];
  if (buildNames.length !== expectedBuild.length) reject("bad-build-set");
  for (let i = 0; i < expectedBuild.length; i++) {
    if (buildNames[i] !== expectedBuild[i]) reject("bad-build-set");
  }
  for (let i = 0; i < n.images.length; i++) {
    const serviceName = n.images[i][0];
    const service = services[serviceName];
    if (!service || !service.build) reject("bad-build-set");
    const context = service.build.context == null ? "" : String(service.build.context);
    const wantContext = serviceName === "mega2" ? mega2 : megaui;
    if (context !== wantContext) reject("bad-context");
    const image = service.image == null ? "" : String(service.image);
    if (image !== n.images[i][1]) reject("bad-image");
  }
  const seen = {};
  for (let i = 0; i < n.images.length; i++) {
    if (seen[n.images[i][1]]) reject("bad-image");
    seen[n.images[i][1]] = true;
  }
  const net = cfg.networks && cfg.networks.default ? cfg.networks.default.name : "";
  if (net !== n.network) reject("bad-network");
  const vol = cfg.volumes && cfg.volumes["mega2-data"] ? cfg.volumes["mega2-data"].name : "";
  if (vol !== n.volume) reject("bad-volume");
  const pg = services.postgres;
  if (!pg) reject("bad-postgres");
  if (envOf(pg.environment, "POSTGRES_HOST_AUTH_METHOD") !== "trust") reject("bad-trust");
  for (let i = 0; i < keys.length; i++) {
    const ports = services[keys[i]].ports || [];
    for (let j = 0; j < ports.length; j++) {
      if (hostIp(ports[j]) !== "127.0.0.1") reject("bad-port");
    }
  }
  process.exit(0);
}

if (mode === "field") {
  const which = process.argv[2];
  let cfg;
  try { cfg = JSON.parse(stdin()); }
  catch (err) { process.exit(2); }
  const pg = cfg.services && cfg.services.postgres ? cfg.services.postgres : {};
  const web = cfg.services && cfg.services["website-next"] ? cfg.services["website-next"] : {};
  const collabSvc = cfg.services && cfg.services["megaui-collab"] ? cfg.services["megaui-collab"] : {};
  const authKey = "BETTER_AUTH_" + "SECRET";
  const collabKey = "MEGA_COLLAB_INTERNAL_" + "TOKEN";
  const user = envOf(pg.environment, "POSTGRES_USER");
  const pass = envOf(pg.environment, "POSTGRES_PASSWORD");
  const ports = pg.ports || [];
  const port = ports.length ? publishedPort(ports[0]) : "";
  const auth = envOf(web.environment, authKey);
  const collab = envOf(collabSvc.environment, collabKey) || envOf(web.environment, collabKey);
  let out = "";
  if (which === "user") out = user;
  else if (which === "port") out = port;
  else if (which === "database-url") {
    out = "postgresql://" + encodeURIComponent(user) + ":" + encodeURIComponent(pass) + "@127.0.0.1:" + port + "/megaui";
  } else if (which === "auth") out = auth;
  else if (which === "collab") out = collab;
  else process.exit(2);
  if (!out) process.exit(3);
  process.stdout.write(out);
  process.exit(0);
}

if (mode === "inventory") {
  const kind = process.argv[2];
  const project = process.argv[3];
  const network = process.argv[4];
  const volume = process.argv[5];
  const images = process.argv.slice(6);
  const lines = stdin().split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let obj;
    try { obj = JSON.parse(line); }
    catch (err) { process.exit(3); }
    if (hasProject(obj.Labels || obj.Label || "", project)) process.exit(4);
    if (kind === "container") {
      const name = String(obj.Names || obj.Name || "");
      if (name === project || name.indexOf(project + "-") === 0) process.exit(4);
    } else if (kind === "volume") {
      if (String(obj.Name || "") === volume) process.exit(4);
    } else if (kind === "network") {
      if (String(obj.Name || "") === network) process.exit(4);
    } else if (kind === "image") {
      const repo = String(obj.Repository || "");
      const tag = String(obj.Tag || "");
      const ref = repo && tag ? repo + ":" + tag : String(obj.Name || "");
      for (let j = 0; j < images.length; j++) {
        if (ref === images[j]) process.exit(4);
      }
    }
  }
  process.exit(0);
}

if (mode === "owns") {
  const project = process.argv[2];
  const lines = stdin().split("\n");
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let obj;
    try { obj = JSON.parse(line); }
    catch (err) { process.exit(3); }
    count += 1;
    if (!hasProject(obj.Labels || obj.Label || "", project)) process.exit(4);
  }
  if (count < 1) process.exit(4);
  process.exit(0);
}

if (mode === "anon") {
  const text = stdin().trim();
  if (!text) process.exit(0);
  let mounts;
  try { mounts = JSON.parse(text); }
  catch (err) { process.exit(3); }
  if (!Array.isArray(mounts)) process.exit(0);
  const ids = [];
  for (let i = 0; i < mounts.length; i++) {
    const mount = mounts[i];
    if (mount && mount.Type === "volume" && typeof mount.Name === "string" && isHex64(mount.Name)) ids.push(mount.Name);
  }
  process.stdout.write(ids.join(" "));
  process.exit(0);
}

if (mode === "parse-only") {
  const lines = stdin().split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try { JSON.parse(line); }
    catch (err) { process.exit(3); }
  }
  process.exit(0);
}

process.exit(2);
'

die() {
  printf '%s\n' "$1" >&2
  exit 1
}

run_timeout() {
  _secs="$1"
  shift
  set -m
  "$@" &
  _pid=$!
  ( sleep "$_secs"; kill -TERM -"$_pid" 2>/dev/null || kill -TERM "$_pid" 2>/dev/null || true ) &
  _watch=$!
  set +m
  wait "$_pid"
  _rc=$?
  kill -TERM -"$_watch" 2>/dev/null || kill -TERM "$_watch" 2>/dev/null || true
  wait "$_watch" 2>/dev/null || true
  if [ "$_rc" -eq 143 ]; then
    return 124
  fi
  return "$_rc"
}

_self=$0
case $_self in
  */*) _script_dir=${_self%/*} ;;
  *) _script_dir=. ;;
esac
root=$(cd "$_script_dir/.." && pwd -P) || die "repository root is missing"
cd "$root" || die "repository root is missing"
mega2=$(cd "$root/../mega2" && pwd -P) || die "mega2 checkout is missing"
docker_dir="$mega2/docker"
compose_file="$docker_dir/docker-compose.test.yml"
[ -f "$compose_file" ] || die "compose file is missing"

up_timeout="${RN45_UP_TIMEOUT:-180}"
http_timeout="${RN45_HTTP_TIMEOUT:-20}"
psql_timeout="${RN45_PSQL_TIMEOUT:-20}"

endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}') || die "docker endpoint query failed"
case "$endpoint" in
  unix:///*) ;;
  *) die "docker endpoint is not a local unix socket" ;;
esac
export DOCKER_HOST="$endpoint"
unset DOCKER_CONTEXT
docker info --format '{{.ServerVersion}}' >/dev/null 2>&1 || die "docker daemon is unavailable"

raw_uuid=$(uuidgen) || die "uuidgen failed"
uuid=$(printf '%s' "$raw_uuid" | node -e "$js" -- lower) || die "uuid is not valid"

project="rn45p-$uuid"
network="rn45n-$uuid"
volume="rn45v-$uuid"
img_mega2="rn45i-mega2:$uuid"
img_init="rn45i-website-db-init:$uuid"
img_collab="rn45i-megaui-collab:$uuid"
img_web="rn45i-website-next:$uuid"

override=$(printf '' | node -e "$js" -- override "$uuid" "$root" "$mega2") || die "override build failed"
frozen=$(
  printf '%s\n' "$override" | docker compose \
    --profile app --profile web \
    --project-directory "$docker_dir" \
    -p "$project" \
    -f "$compose_file" \
    -f - \
    config --format json
) || die "compose config failed"
printf '%s\n' "$frozen" | node -e "$js" -- validate "$uuid" "$root" "$mega2" >/dev/null || die "compose config rejected"

inventory_kind() {
  _kind="$1"
  shift
  if ! _raw=$("$@" 2>/dev/null); then
    die "inventory query failed"
  fi
  printf '%s\n' "$_raw" | node -e "$js" -- inventory "$_kind" "$project" "$network" "$volume" "$img_mega2" "$img_init" "$img_collab" "$img_web" >/dev/null || die "inventory rejected"
}

inventory_kind container docker container ls -a --no-trunc --format '{{json .}}'
inventory_kind volume docker volume ls --format '{{json .}}'
inventory_kind network docker network ls --format '{{json .}}'
inventory_kind image docker image ls -a --no-trunc --format '{{json .}}'

pg_user=$(printf '%s\n' "$frozen" | node -e "$js" -- field user)
pg_port=$(printf '%s\n' "$frozen" | node -e "$js" -- field port)
database_url=$(printf '%s\n' "$frozen" | node -e "$js" -- field database-url)
auth_secret=$(printf '%s\n' "$frozen" | node -e "$js" -- field auth)
collab_token=$(printf '%s\n' "$frozen" | node -e "$js" -- field collab)

compose_frozen() {
  printf '%s\n' "$frozen" | docker compose \
    --profile app --profile web \
    --project-directory "$docker_dir" \
    -p "$project" \
    -f - \
    "$@"
}

compose_up() {
  compose_frozen up -d --build --wait --wait-timeout "$up_timeout" >/dev/null 2>&1
}

check_port() {
  _port="$1"
  _raw=$(docker container ls -a --filter "publish=$_port" --format '{{json .}}' 2>/dev/null) || return 1
  printf '%s\n' "$_raw" | node -e "$js" -- owns "$project" >/dev/null
}

probe_http() {
  curl -fsS --max-time "$http_timeout" --url "$1" >/dev/null 2>&1
}

sql_ident="SELECT (SELECT system_identifier::text FROM pg_control_system()) || chr(124) || current_database()"

probe_container_psql() {
  # The published host port is not reachable as that port inside the container.
  compose_frozen exec -T postgres psql -h 127.0.0.1 -p 5432 -U "$pg_user" -d megaui -tA -c "$sql_ident"
}

probe_host_psql() {
  psql -h 127.0.0.1 -p "$pg_port" -U "$pg_user" -d megaui -tA -c "$sql_ident"
}

run_pnpm() {
  (
    export E2E_BASE_URL="http://127.0.0.1:17001"
    export E2E_SKIP_WEBSERVER="1"
    export BETTER_AUTH_URL="http://127.0.0.1:17001"
    export EMAIL_PROVIDER="test"
    export EMAIL_DEFAULT_FROM="noreply@mega2-it.test"
    export AUTH_MODE="legacy"
    export AUTH_PROVIDER="local"
    export MEGA2_PUBLIC_BASE_URL="http://127.0.0.1:19180"
    export NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL="ws://127.0.0.1:17002"
    export DATABASE_URL="$database_url"
    _auth_key=$(printf '%s%s' "BETTER_AUTH_" "SECRET")
    _collab_key=$(printf '%s%s' "MEGA_COLLAB_INTERNAL_" "TOKEN")
    export "$_auth_key=$auth_secret"
    export "$_collab_key=$collab_token"
    pnpm exec playwright test "$@"
  )
}

cleanup_fail=0
note_cleanup() {
  printf '%s\n' "$1" >&2
  cleanup_fail=1
}

do_cleanup() {
  _cids=""
  if ! _cids=$(docker container ls -a --filter "label=com.docker.compose.project=$project" --format '{{.ID}}' 2>/dev/null); then
    note_cleanup "cleanup query failed: container"
    _cids=""
  fi
  _anons=""
  for _cid in $_cids; do
    _mounts=$(docker container inspect --format '{{json .Mounts}}' "$_cid" 2>/dev/null) || {
      note_cleanup "cleanup query failed: mount"
      continue
    }
    _ids=$(printf '%s' "$_mounts" | node -e "$js" -- anon 2>/dev/null) || {
      note_cleanup "cleanup filter failed: mount"
      continue
    }
    if [ -n "$_ids" ]; then
      _anons="$_anons $_ids"
    fi
  done

  compose_frozen down -v >/dev/null 2>&1 || note_cleanup "cleanup failed: down"

  for _anon in $_anons; do
    if docker volume inspect "$_anon" >/dev/null 2>&1; then
      docker volume rm "$_anon" >/dev/null 2>&1 || note_cleanup "cleanup failed: anonymous-volume $_anon"
    fi
  done

  for _image in "$img_mega2" "$img_init" "$img_collab" "$img_web"; do
    if docker image inspect "$_image" >/dev/null 2>&1; then
      docker image rm "$_image" >/dev/null 2>&1 || note_cleanup "cleanup failed: image $_image"
    fi
  done

  if ! _left=$(docker container ls -a --filter "label=com.docker.compose.project=$project" --format '{{json .}}' 2>/dev/null); then
    note_cleanup "recheck query failed: container"
  elif [ -n "$_left" ]; then
    if ! printf '%s\n' "$_left" | node -e "$js" -- parse-only >/dev/null 2>&1; then
      note_cleanup "recheck filter failed: container"
    else
      note_cleanup "residual container $_left"
    fi
  fi

  if ! _left=$(docker network ls --filter "name=$network" --format '{{json .}}' 2>/dev/null); then
    note_cleanup "recheck query failed: network"
  elif [ -n "$_left" ]; then
    if ! printf '%s\n' "$_left" | node -e "$js" -- parse-only >/dev/null 2>&1; then
      note_cleanup "recheck filter failed: network"
    else
      note_cleanup "residual network $_left"
    fi
  fi

  if ! _left=$(docker volume ls --filter "name=$volume" --format '{{json .}}' 2>/dev/null); then
    note_cleanup "recheck query failed: volume"
  elif [ -n "$_left" ]; then
    if ! printf '%s\n' "$_left" | node -e "$js" -- parse-only >/dev/null 2>&1; then
      note_cleanup "recheck filter failed: volume"
    else
      note_cleanup "residual volume $_left"
    fi
  fi

  for _image in "$img_mega2" "$img_init" "$img_collab" "$img_web"; do
    if docker image inspect "$_image" >/dev/null 2>&1; then
      note_cleanup "residual image $_image"
    fi
  done

  for _anon in $_anons; do
    if docker volume inspect "$_anon" >/dev/null 2>&1; then
      note_cleanup "residual anonymous-volume $_anon"
    fi
  done
}

up_rc=0
probe_rc=0
spec_rc=0
run_timeout "$up_timeout" compose_up || up_rc=$?

if [ "$up_rc" -eq 0 ]; then
  if ! check_port 19180 || ! check_port 17001 || ! check_port 17002; then
    probe_rc=1
  else
    run_timeout "$http_timeout" probe_http "http://127.0.0.1:19180/api/openapi.json" || probe_rc=$?
    if [ "$probe_rc" -eq 0 ]; then
      run_timeout "$http_timeout" probe_http "http://127.0.0.1:17001/api/health" || probe_rc=$?
    fi
    if [ "$probe_rc" -eq 0 ]; then
      run_timeout "$http_timeout" probe_http "http://127.0.0.1:17002/health" || probe_rc=$?
    fi
    if [ "$probe_rc" -eq 0 ]; then
      container_ident=$(run_timeout "$psql_timeout" probe_container_psql 2>/dev/null) || probe_rc=$?
    fi
    if [ "$probe_rc" -eq 0 ]; then
      host_ident=$(run_timeout "$psql_timeout" probe_host_psql 2>/dev/null) || probe_rc=$?
    fi
    if [ "$probe_rc" -eq 0 ]; then
      host_db=${host_ident##*|}
      container_db=${container_ident##*|}
      host_id=${host_ident%%|*}
      container_id=${container_ident%%|*}
      if [ "$host_db" != "megaui" ] || [ "$container_db" != "megaui" ]; then
        probe_rc=1
      fi
      if [ "$probe_rc" -eq 0 ] && { [ "$host_id" != "$container_id" ] || [ -z "$host_id" ]; }; then
        probe_rc=1
      fi
    fi
    if [ "$probe_rc" -eq 0 ]; then
      run_pnpm "$@" || spec_rc=$?
    fi
  fi
fi

do_cleanup || cleanup_fail=1

if [ "$spec_rc" -ne 0 ]; then
  exit "$spec_rc"
fi
if [ "$up_rc" -ne 0 ]; then
  exit "$up_rc"
fi
if [ "$probe_rc" -ne 0 ]; then
  exit "$probe_rc"
fi
if [ "$cleanup_fail" -ne 0 ]; then
  exit 1
fi
exit 0
