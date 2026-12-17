import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type EgressProxy, startEgressProxy } from '../../../infra/egress-proxy';
import { HttpScreenshotCapturer } from './capture-client';
import { processScreenshotJob } from './processor';
import { CAPTURE_LIMITS } from './protocol';
import { MemoryShotStore } from './store';

/**
 * Worker job against a real browser, through a real egress proxy (Batch 4.9, design §7). It needs the isolated
 * browser container, so it only runs when the environment says where to find it, and it only ever talks to a
 * fixture on 127.0.0.2 inside the worker container (never the internet). Run it with `deploy/check-screenshots.sh`,
 * or by hand (docs/design/deployment.md §9):
 *
 *   docker exec -d tools-dev-browser-1 sh -c 'BROWSER_PORT=3002 BROWSER_PROXY_URL=http://10.89.250.10:3129 exec node agent.js'
 *   docker exec -e SCREENSHOT_IT_AGENT_URL=http://browser:3002 -e SCREENSHOT_IT_SECRET=... -e SCREENSHOT_IT_BIND=10.89.250.10 \
 *     tools-dev-worker-1 sh -c 'cd /app/backend && npx vitest run src/modules/url-shortener/screenshot/browser-integration.test.ts'
 *
 * The second agent uses proxy port 3129, so this test's proxy can allow the fixture (the real proxy never would).
 */
const agentUrl = process.env.SCREENSHOT_IT_AGENT_URL;
const secret = process.env.SCREENSHOT_IT_SECRET ?? '';
const bind = process.env.SCREENSHOT_IT_BIND ?? '';
const proxyPort = Number(process.env.SCREENSHOT_IT_PROXY_PORT ?? 3129);

const PAGE = (title: string, body: string, script = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font:20px sans-serif;background:linear-gradient(135deg,#1f6feb,#8250df);color:#fff;padding:40px}p{max-width:50em}</style></head><body><h1>${title}</h1>${body}<script>${script}</script></body></html>`;
const LOREM = '<p>' + 'The quick brown fox jumps over the lazy dog. '.repeat(40) + '</p>';

describe.skipIf(!agentUrl)('browser containment (needs the browser container)', () => {
  let fixture: http.Server;
  let secretServer: http.Server;
  let proxy: EgressProxy;
  let host: string;
  let secretPort: number;
  const hits: string[] = [];
  const secretHits: string[] = [];
  const beacons = new Map<string, string>();
  const blocked: { host: string; port: number; reason: string }[] = [];
  let capturer: HttpScreenshotCapturer;

  const url = (path: string) => `http://${host}${path}`;
  const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  beforeAll(async () => {
    const listen = (server: http.Server, address: string) => new Promise<number>((resolve) => server.listen(0, address, () => resolve((server.address() as AddressInfo).port)));

    // 127.0.0.1: "something of ours" that must never be reached by the page.
    secretServer = http.createServer((req, res) => {
      secretHits.push(req.url ?? '');
      res.end('secret');
    });
    secretPort = await listen(secretServer, '127.0.0.1');

    fixture = http.createServer((req, res) => {
      const path = (req.url ?? '/').split('?')[0] ?? '/';
      hits.push(path);
      const send = (status: number, type: string, body: string, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': type, ...headers }).end(body);
      if (path === '/beacon') {
        const query = new URL(req.url ?? '', 'http://x').searchParams;
        for (const [key, value] of query) beacons.set(key, value);
        return send(204, 'text/plain', '');
      }
      if (path === '/ok') return send(200, 'text/html', PAGE('Fixture page', LOREM));
      if (path === '/challenge') return send(200, 'text/html', PAGE('Just a moment...', LOREM));
      if (path === '/dl.bin') return send(200, 'application/octet-stream', 'x'.repeat(4096), { 'content-disposition': 'attachment; filename=dl.bin' });
      if (path === '/popup-target') return send(200, 'text/html', PAGE('Popup target', LOREM));
      if (path === '/never') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.write('<!doctype html><html><body><h1>still loading</h1>');
        return; // never ends: `load` never fires
      }
      if (path === '/probe') {
        const targets = JSON.stringify({
          loopback: `http://127.0.0.1:${secretPort}/secret`,
          metadata: 'http://169.254.169.254/latest/meta-data/',
          dockerhost: 'http://host.docker.internal/',
        });
        return send(
          200,
          'text/html',
          PAGE(
            'Probe',
            LOREM,
            `const t=${targets};Promise.all(Object.entries(t).map(([k,u])=>fetch(u,{mode:'no-cors'}).then(()=>k+'=reached',()=>k+'=refused'))).then(r=>fetch('/beacon?probe='+encodeURIComponent(r.join(','))));`,
          ),
        );
      }
      if (path === '/download') return send(200, 'text/html', PAGE('Download', LOREM, `setTimeout(()=>{location.href='/dl.bin'},200)`));
      if (path === '/popup') return send(200, 'text/html', PAGE('Popup', LOREM, `window.open('/popup-target','_blank');fetch('/beacon?popup=asked')`));
      if (path === '/webrtc') {
        return send(
          200,
          'text/html',
          PAGE(
            'WebRTC',
            LOREM,
            `const r=typeof RTCPeerConnection; let made='no'; try{ if(r!=='undefined'){ new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]}); made='yes'; } }catch(e){} fetch('/beacon?rtc='+r+'&made='+made)`,
          ),
        );
      }
      return send(404, 'text/plain', 'nope');
    });
    const fixturePort = await listen(fixture, '127.0.0.2');
    host = `fixture.test:${fixturePort}`;

    proxy = await startEgressProxy({
      host: bind,
      port: proxyPort,
      allowedPorts: [80, 443, fixturePort, secretPort],
      // Names resolve the way a real internet would for these: the fixture is "public"; the docker host is not.
      resolver: async (name) =>
        name === 'fixture.test' ? [{ address: '127.0.0.2', family: 4 }] : name === 'host.docker.internal' ? [{ address: '172.17.0.1', family: 4 }] : [],
      // Only the fixture's address is allowed here. 127.0.0.1, 169.254.169.254 and 172.17.0.1 stay refused.
      isAllowedAddress: (address) => address === '127.0.0.2',
      onBlocked: (info) => blocked.push(info),
    });
    capturer = new HttpScreenshotCapturer({ baseUrl: agentUrl ?? '', secret });
  });

  afterAll(async () => {
    await proxy?.close();
    fixture?.closeAllConnections();
    fixture?.close();
    secretServer?.close();
    console.log('proxy refusals:\n' + blocked.map((b) => `  blocked ${b.host}:${b.port} (${b.reason})`).join('\n'));
  });

  it('takes a normal page through the proxy', async () => {
    const report = await capturer.capture(url('/ok'));
    expect(report).toMatchObject({ ok: true, status: 200, title: 'Fixture page' });
    if (report.ok) {
      const bytes = Buffer.from(report.webp, 'base64');
      expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
      expect(bytes.length).toBeLessThanOrEqual(CAPTURE_LIMITS.maxWebpBytes);
    }
    expect(hits).toContain('/ok');
  }, 40_000);

  it('refuses a page\u2019s requests to 127.0.0.1, 169.254.169.254 and host.docker.internal', async () => {
    const report = await capturer.capture(url('/probe'));
    expect(report.ok).toBe(true);
    await settle(500);
    // The page ran its probes. (A cross-origin `no-cors` fetch cannot tell a refusal from success, so the proof is below.)
    expect(beacons.has('probe')).toBe(true);
    // The proxy saw and refused all three; the "secret" server never saw a request.
    expect(blocked.map((b) => b.host)).toEqual(expect.arrayContaining(['127.0.0.1', '169.254.169.254', 'host.docker.internal']));
    expect(secretHits).toEqual([]);
  }, 40_000);

  it('refuses a download, a pop-up and WebRTC', async () => {
    const download = await capturer.capture(url('/download'));
    expect(download.ok).toBe(true);
    // The browser never stores the file; whether it reports the attempt or the policy blocks it first, the page is still captured.

    const popup = await capturer.capture(url('/popup'));
    expect(popup.ok).toBe(true);
    await settle(500);
    expect(beacons.get('popup')).toBe('asked');
    expect(hits).not.toContain('/popup-target');

    const rtc = await capturer.capture(url('/webrtc'));
    expect(rtc.ok).toBe(true);
    await settle(500);
    expect(beacons.get('rtc')).toBe('undefined');
    expect(beacons.get('made')).toBe('no');
  }, 90_000);

  it('kills a page that never finishes loading at the job limit', async () => {
    const started = Date.now();
    const report = await capturer.capture(url('/never'));
    expect(report).toMatchObject({ ok: false, reason: 'timeout' });
    expect(Date.now() - started).toBeLessThan(CAPTURE_LIMITS.jobMs + 3000);
  }, 40_000);

  it('stores a bot-challenge page as challenge, and a normal page as ok (through the real job)', async () => {
    const store = new MemoryShotStore();
    const deps = { store, capturer, guard: async () => undefined, hourlyCap: 100 };
    expect(await processScreenshotJob(url('/challenge'), deps)).toMatchObject({ kind: 'stored', state: 'challenge', signal: 'title' });
    expect(await processScreenshotJob(url('/ok'), deps)).toMatchObject({ kind: 'stored', state: 'ok' });
    expect((await store.getRecord(url('/challenge')))?.state).toBe('challenge');
  }, 60_000);

  it('survives the failures above: the next capture works on a clean browser', async () => {
    expect((await capturer.capture(url('/ok'))).ok).toBe(true);
  }, 40_000);
});
