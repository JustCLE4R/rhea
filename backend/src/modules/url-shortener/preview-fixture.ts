import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Resolver } from '../../infra/net-guard';
import type { SafeFetchOptions } from '../../infra/safe-fetch';

/**
 * Test support for the link preview: a loopback HTTP server that plays "the destination", plus the
 * resolver and address policy that let `safeFetch` reach it (its test hook). Tests never touch the
 * real internet.
 */

export const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

export interface Fixture {
  port: number;
  /** Requests received per path. */
  hits: Map<string, number>;
  /** User-Agent / Accept / Cookie / Referer of the latest request per path. */
  seen: Map<string, { ua: string; accept: string; cookie: string | undefined; referer: string | undefined }>;
  url(path: string, host?: string): string;
  fetchOptions: Pick<SafeFetchOptions, 'resolver' | 'isAllowedAddress' | 'allowedPorts'>;
  total(): number;
  reset(): void;
  close(): Promise<void>;
}

const page = (head: string, body = '<p>hello</p>') => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

export async function startFixture(): Promise<Fixture> {
  const hits = new Map<string, number>();
  const fixture: Fixture = {
    port: 0,
    hits,
    seen: new Map(),
    url: (path, host = 'site.fixture.org') => `http://${host}:${fixture.port}${path}`,
    fetchOptions: { allowedPorts: [], isAllowedAddress: (address) => address === '127.0.0.1' },
    total: () => [...hits.values()].reduce((a, b) => a + b, 0),
    reset: () => {
      hits.clear();
      fixture.seen.clear();
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };

  const server = http.createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0] ?? '';
    hits.set(path, (hits.get(path) ?? 0) + 1);
    fixture.seen.set(path, { ua: String(req.headers['user-agent']), accept: String(req.headers.accept), cookie: req.headers.cookie, referer: req.headers.referer });
    const html = (status: number, body: string, extra: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...extra }).end(body);
    switch (path) {
      case '/ok':
        return html(
          200,
          page(
            '<title>Plain title</title><meta property="og:title" content="Fixture Article"><meta property="og:description" content="A description of the fixture article."><meta property="og:site_name" content="Fixture Site"><meta property="og:image" content="/thumb.png">',
          ),
        );
      case '/count':
        return html(200, page('<meta property="og:title" content="Counted page">'));
      case '/xss':
        return html(
          200,
          page(
            '<title>&lt;script&gt;alert(1)&lt;/script&gt;</title><meta property="og:description" content="&quot;&gt;&lt;img src=x onerror=alert(2)&gt;"><meta property="og:site_name" content="<b>bold</b>"><meta property="og:image" content="javascript:alert(3)">',
          ),
        );
      case '/raw-title':
        return html(200, page('<title><script>alert(4)</script></title>'));
      case '/bare':
        return html(200, '<html><body>nothing to see</body></html>');
      case '/latin1':
        return res.writeHead(200, { 'content-type': 'text/html; charset=iso-8859-1' }).end(Buffer.from('<head><title>Caf\u00e9 cr\u00e8me</title></head>', 'latin1'));
      case '/file.zip':
        return res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="a.zip"' }).end(Buffer.alloc(3000, 1));
      case '/get':
        return res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(Buffer.alloc(100));
      case '/doc.pdf':
        return res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF-1.4');
      case '/redirect':
        return res.writeHead(302, { location: `http://other.fixture.org:${fixture.port}/ok` }).end();
      case '/to-private':
        return res.writeHead(302, { location: `http://private.fixture.org:${fixture.port}/secret` }).end();
      case '/slow':
        return; // never answers: the preview fetch must time out
      case '/missing-page':
        return html(404, '<title>nope</title>');
      case '/err':
        return html(503, 'busy');
      case '/svg-image':
        return html(200, page('<meta property="og:title" content="SVG image"><meta property="og:image" content="/pic.svg">'));
      case '/big-image':
        return html(200, page('<meta property="og:title" content="Big image"><meta property="og:image" content="/big.png">'));
      case '/missing-image':
        return html(200, page('<meta property="og:title" content="Missing image"><meta property="og:image" content="/nothing.png">'));
      case '/thumb.png':
        return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG_BYTES);
      case '/big.png':
        return res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.concat([PNG_BYTES, Buffer.alloc(5000)]));
      case '/pic.svg':
        return res.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
      case '/lie.png':
        return res.writeHead(200, { 'content-type': 'image/png' }).end('<html>not an image</html>');
      case '/lying-image':
        return html(200, page('<meta property="og:image" content="/lie.png">'));
      default:
        if (/^\/img-\d+\.png$/.test(path)) return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG_BYTES);
        if (path.startsWith('/img-page-')) {
          // /img-page-N: a page that has its own image /img-N.png
          const n = path.replace('/img-page-', '');
          return html(200, page(`<meta property="og:title" content="Image page ${n}"><meta property="og:image" content="/img-${n}.png">`));
        }
        if (path.startsWith('/p/')) return html(200, page(`<meta property="og:title" content="Page ${path}">`));
        return html(404, 'not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fixture.port = (server.address() as AddressInfo).port;
  fixture.fetchOptions = {
    ...fixture.fetchOptions,
    allowedPorts: [fixture.port],
    resolver: (async (host) => {
      if (host === 'private.fixture.org') return [{ address: '10.1.2.3', family: 4 }];
      if (host.endsWith('.fixture.org')) return [{ address: '127.0.0.1', family: 4 }];
      throw new Error('ENOTFOUND');
    }) satisfies Resolver,
  };
  return fixture;
}
