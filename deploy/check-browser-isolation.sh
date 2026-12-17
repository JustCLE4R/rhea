#!/usr/bin/env bash
# Scripted isolation check for the screenshot browser (Batch 4.9, docs/plans/batch-4.9-design.md §3 and §7).
# It runs INSIDE the browser container (nothing is installed there: `docker exec -i ... node -` reads the script
# from stdin) and proves, from the browser's point of view, that:
#   - Redis, MySQL, the backend and the gateway are unreachable (by name and by their real IPs);
#   - the host (host.docker.internal, the docker gateways, the LAN) and the internet are unreachable directly;
#   - only the egress proxy is reachable;
#   - no .env file and none of our secrets' variable names exist, the filesystem is read-only, it is not root,
#     and it has no capabilities.
#
#   deploy/check-browser-isolation.sh                          # production names (tools-browser, tools-redis, ...)
#   BROWSER=tools-dev-browser-1 REDIS=tools-dev-redis-1 BACKEND=tools-dev-backend-1 MYSQL=tools-dev-mysql-1 \
#     PROXY=10.89.250.10:3128 GATEWAY= deploy/check-browser-isolation.sh
#
# Exit code 0 only when every check passes.
set -euo pipefail

BROWSER="${BROWSER:-tools-browser}"
REDIS="${REDIS:-tools-redis}"
BACKEND="${BACKEND:-tools-backend}"
GATEWAY="${GATEWAY-tools-gateway}"
MYSQL="${MYSQL-}"
PROXY="${PROXY:-10.89.250.10:3128}"

ip_of() { # first IPv4 address of a container, or empty
  [ -n "${1:-}" ] || return 0
  docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$1" 2>/dev/null | awk '{print $1}'
}

targets=()
add() { # label host port
  [ -n "${2:-}" ] && targets+=("$1=$2:$3")
  return 0
}
add redis-name redis 6379
add redis-ip "$(ip_of "$REDIS")" 6379
add backend-name backend 3000
add backend-ip "$(ip_of "$BACKEND")" 3000
add gateway-name tools-gateway 80
add gateway-ip "$(ip_of "$GATEWAY")" 80
add mysql-name mysql 3306
add mysql-ip "$(ip_of "$MYSQL")" 3306
add host-mysql host.docker.internal 3306
add docker-bridge-gateway 172.17.0.1 3306
add browser-net-gateway 10.89.250.1 80
add internet-ip 1.1.1.1 443
add internet-name example.com 443

TARGETS="$(IFS=,; echo "${targets[*]}")" PROXY="$PROXY" docker exec -i -e TARGETS -e PROXY "$BROWSER" node --input-type=module - <<'JS'
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

function probe(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: 3000 });
    socket.once('connect', () => (socket.destroy(), resolve('REACHABLE')));
    socket.once('timeout', () => (socket.destroy(), resolve('timeout')));
    socket.once('error', (err) => resolve(err.code ?? 'error'));
  });
}

console.log('--- network: everything of ours must be unreachable');
for (const entry of (process.env.TARGETS ?? '').split(',').filter(Boolean)) {
  const [label, address] = entry.split('=');
  const at = address.lastIndexOf(':');
  const result = await probe(address.slice(0, at), Number(address.slice(at + 1)));
  check(`${label} ${address} unreachable`, result !== 'REACHABLE', result);
}

console.log('--- network: only the egress proxy is reachable');
const [proxyHost, proxyPort] = (process.env.PROXY ?? '').split(':');
const proxyResult = await probe(proxyHost, Number(proxyPort));
check(`egress proxy ${proxyHost}:${proxyPort} reachable`, proxyResult === 'REACHABLE', proxyResult);

console.log('--- through the proxy: a private address is refused, a public one is not');
function viaProxy(target) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: proxyHost, port: Number(proxyPort), timeout: 8000 });
    let data = '';
    socket.on('connect', () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    socket.on('data', (chunk) => {
      data += chunk;
      socket.destroy();
    });
    socket.on('close', () => resolve(data.split('\r\n')[0] || 'no answer'));
    socket.on('timeout', () => (socket.destroy(), resolve('timeout')));
    socket.on('error', () => resolve('error'));
  });
}
for (const target of ['127.0.0.1:80', '169.254.169.254:80', '10.89.250.10:3128', '172.17.0.1:80', 'host.docker.internal:80', 'redis:6379', 'localhost:80']) {
  const answer = await viaProxy(target);
  check(`proxy refuses CONNECT ${target}`, /^HTTP\/1\.1 (403|400|502)/.test(answer), answer);
}

console.log('--- the container itself');
const walk = (dir, found = []) => {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (['/proc', '/sys', '/dev', '/usr/lib', '/usr/share', '/var/lib'].includes(full) || full.includes('/node_modules/')) continue;
    if (entry.isDirectory()) walk(full, found);
    else if (/^\.env($|\.)/.test(entry.name)) found.push(full);
  }
  return found;
};
const envFiles = walk('/');
check('no .env file anywhere on the filesystem', envFiles.length === 0, envFiles.join(', ') || 'none found');
const names = Object.keys(process.env);
const forbidden = names.filter((name) => /^(DATABASE_URL|REDIS_URL|MYSQL|URL_SHORTENER|MEDIA_DOWNLOADER|SCREENSHOT_BROWSER_SECRET)/.test(name));
check('no database, Redis or app variables in the environment', forbidden.length === 0, `variables: ${names.filter((n) => /^BROWSER_/.test(n)).join(', ')}`);
let writable = true;
try {
  fs.writeFileSync('/opt/agent/probe', 'x');
} catch {
  writable = false;
}
check('root filesystem is read-only', !writable);
check('not running as root', process.getuid() !== 0, `uid ${process.getuid()}`);
const caps = fs.readFileSync('/proc/self/status', 'utf8').match(/CapEff:\s+(\w+)/)?.[1] ?? '?';
check('no capabilities', /^0+$/.test(caps), `CapEff ${caps}`);
const status = fs.readFileSync('/proc/self/status', 'utf8');
check('no-new-privileges is set', /NoNewPrivs:\s+1/.test(status));
check('seccomp filter is active', /Seccomp:\s+2/.test(status));
const files = ['/opt/agent'].flatMap((dir) => fs.readdirSync(dir));
check('the only code is the agent and its pinned dependency', files.sort().join(',') === 'agent.js,node_modules,package-lock.json,package.json', files.join(','));

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 ? 0 : 1);
JS
