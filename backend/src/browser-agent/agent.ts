import http from 'node:http';
import { CAPTURE_LIMITS, type CaptureFailure, type CaptureReport } from '../modules/url-shortener/screenshot/protocol';
import { safeEqual } from './auth';
import { ScreenshotBrowser } from './capture';

/**
 * The browser agent (`dist/browser-agent.js`, the `browser` container, Batch 4.9, design §3). It is the only
 * way to drive the browser: a tiny HTTP API on `browser_net` with one capture endpoint behind a bearer secret.
 * The container holds no database, no Redis, no `.env`: only this secret, the proxy address and Chromium.
 */

const MIN_SECRET_LENGTH = 32;

function readConfig(env: NodeJS.ProcessEnv) {
  const secret = env.BROWSER_CONTROL_SECRET?.trim() ?? '';
  const proxyUrl = env.BROWSER_PROXY_URL?.trim() ?? '';
  if (secret.length < MIN_SECRET_LENGTH) throw new Error(`BROWSER_CONTROL_SECRET must be set (at least ${MIN_SECRET_LENGTH} characters).`);
  if (!/^http:\/\/[^/\s]+:\d+$/.test(proxyUrl)) throw new Error('BROWSER_PROXY_URL must be like http://172.28.250.10:3128 (the worker on browser_net).');
  return {
    secret,
    proxyUrl,
    host: env.BROWSER_HOST?.trim() || '0.0.0.0',
    port: Number(env.BROWSER_PORT ?? 3001),
    executablePath: env.BROWSER_EXECUTABLE?.trim() || '/usr/bin/chromium',
    noSandbox: /^(1|true|yes)$/i.test(env.BROWSER_NO_SANDBOX ?? ''),
    maxJobsPerBrowser: Number(env.BROWSER_MAX_JOBS ?? 20),
  };
}

function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function main(): Promise<void> {
  const config = readConfig(process.env);
  const browser = new ScreenshotBrowser(config);
  console.log(JSON.stringify({ msg: 'browser agent starting', port: config.port, sandbox: !config.noSandbox, proxy: config.proxyUrl }));

  const send = (res: http.ServerResponse, status: number, body: CaptureReport | { ok: boolean; [key: string]: unknown }) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store' }).end(text);
  };
  const refuse = (res: http.ServerResponse, status: number, reason: CaptureFailure['reason'], message: string) => send(res, status, { ok: false, reason, message });

  const server = http.createServer((req, res) => {
    void (async () => {
      if (req.method === 'GET' && req.url === '/health') {
        send(res, 200, { ok: true, busy: browser.isBusy });
        return;
      }
      if (req.method !== 'POST' || req.url !== '/capture') {
        refuse(res, 404, 'bad-request', 'Not found.');
        return;
      }
      const auth = req.headers.authorization ?? '';
      if (!auth.startsWith('Bearer ') || !safeEqual(auth.slice('Bearer '.length), config.secret)) {
        refuse(res, 401, 'bad-request', 'Unauthorized.');
        return;
      }
      let url: unknown;
      try {
        url = (JSON.parse(await readBody(req, 4096)) as { url?: unknown }).url;
      } catch {
        refuse(res, 400, 'bad-request', 'Send {"url": "..."}.');
        return;
      }
      if (typeof url !== 'string') {
        refuse(res, 400, 'bad-request', 'Send {"url": "..."}.');
        return;
      }
      const report = await browser.capture(url);
      send(res, report.ok ? 200 : report.reason === 'busy' ? 503 : 200, report);
    })().catch(() => {
      if (!res.headersSent) refuse(res, 500, 'browser', 'The agent failed.');
    });
  });
  server.requestTimeout = CAPTURE_LIMITS.clientMs + 5_000;
  server.headersTimeout = 10_000;
  server.listen(config.port, config.host, () => console.log(JSON.stringify({ msg: 'browser agent listening', host: config.host, port: config.port })));

  const shutdown = () => {
    server.close();
    void browser.close().finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

main().catch((err: unknown) => {
  console.error('The browser agent is not configured and stays idle:', err instanceof Error ? err.message : err);
  // Idle instead of exiting, so `restart: unless-stopped` does not crash-loop; the healthcheck reports it.
  setInterval(() => undefined, 1 << 30);
  process.once('SIGTERM', () => process.exit(0));
});
