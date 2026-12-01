import { describe, expect, it } from 'vitest';
import {
  analyzeCookies,
  checkSecurityHeaders,
  corsHeaders,
  decodeChunked,
  detectBodyLanguage,
  getHeader,
  parseJsonBody,
  parseRawResponse,
  SAMPLE_RESPONSE,
  summarizeCaching,
} from './logic';

describe('parseRawResponse', () => {
  it('returns nothing for empty input', () => {
    expect(parseRawResponse('')).toEqual({ chain: [], final: null, errors: [], warnings: [] });
    expect(parseRawResponse('  \n ').final).toBeNull();
  });

  it('parses the sample redirect chain and final JSON response', () => {
    const result = parseRawResponse(SAMPLE_RESPONSE);
    expect(result.errors).toEqual([]);
    expect(result.chain.map((r) => r.status)).toEqual([301, 200]);
    expect(result.final).toMatchObject({ httpVersion: 'HTTP/2', status: 200, statusText: 'OK' });
    expect(getHeader(result.final?.headers ?? [], 'Content-Type')).toBe('application/json; charset=utf-8');
    expect(result.final?.body.startsWith('{"id":42')).toBe(true);
  });

  it('handles LF-only input, 100 Continue and folded headers', () => {
    const raw = 'HTTP/1.1 100 Continue\n\nHTTP/1.1 201 Created\nX-Long: part one\n  part two\nContent-Type: text/plain\n\nhello';
    const result = parseRawResponse(raw);
    expect(result.chain.map((r) => r.status)).toEqual([100, 201]);
    expect(getHeader(result.final?.headers ?? [], 'x-long')).toBe('part one part two');
    expect(result.final?.body).toBe('hello');
  });

  it('requires a status line', () => {
    expect(parseRawResponse('{"just":"json"}').errors[0]).toContain('HTTP status line');
  });

  it('decodes chunked bodies and warns on bad framing', () => {
    const ok = parseRawResponse('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n');
    expect(ok.final?.body).toBe('hello world');
    const bad = parseRawResponse('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nnot chunked');
    expect(bad.warnings[0]).toContain('chunked');
    expect(bad.final?.body).toBe('not chunked');
  });

  it('warns about compression, Content-Length mismatches and bodies on 204', () => {
    expect(parseRawResponse('HTTP/1.1 200 OK\nContent-Encoding: gzip\n\n\u001f\u008b').warnings[0]).toContain('gzip');
    expect(parseRawResponse('HTTP/1.1 200 OK\nContent-Length: 99\n\nshort').warnings[0]).toContain('Content-Length says 99');
    expect(parseRawResponse('HTTP/1.1 200 OK\nContent-Length: 5\n\nhello').warnings).toEqual([]);
    expect(parseRawResponse('HTTP/1.1 204 No Content\n\noops').warnings[0]).toContain('must not have a body');
  });

  it('reports malformed header lines without failing', () => {
    const result = parseRawResponse('HTTP/1.1 200 OK\nthis is not a header\nX-Ok: 1\n\nbody');
    expect(result.warnings[0]).toContain('malformed header');
    expect(getHeader(result.final?.headers ?? [], 'x-ok')).toBe('1');
  });

  it('fills in a status text when missing', () => {
    expect(parseRawResponse('HTTP/2 404\n\n').final?.statusText).toBe('Not Found');
  });
});

describe('decodeChunked', () => {
  it('counts chunk sizes in bytes (UTF-8)', () => {
    expect(decodeChunked('3\r\n€\r\n0\r\n\r\n')).toBe('€');
    expect(decodeChunked('zz\r\n')).toBeNull();
  });
});

describe('detectBodyLanguage', () => {
  it.each([
    ['application/json', '', 'json'],
    ['application/ld+json', '', 'json'],
    ['text/html; charset=utf-8', '', 'html'],
    ['application/rss+xml', '', 'xml'],
    [null, '{"a":1}', 'json'],
    [null, '{not json', 'plain'],
    [null, '<!DOCTYPE html><html>', 'html'],
    [null, '<?xml version="1.0"?><a/>', 'xml'],
    [null, 'plain words', 'plain'],
  ] as const)('%s / %s → %s', (type, body, language) => {
    expect(detectBodyLanguage(type, body)).toBe(language);
  });
});

describe('parseJsonBody', () => {
  it('pretty-prints valid JSON and reports invalid JSON', () => {
    expect(parseJsonBody('{"a":1}')).toEqual({ value: { a: 1 }, pretty: '{\n  "a": 1\n}', error: null });
    expect(parseJsonBody('{bad').error).toBeTruthy();
    expect(parseJsonBody('')).toEqual({ value: null, pretty: '', error: null });
  });
});

describe('header insights', () => {
  const headers = parseRawResponse(SAMPLE_RESPONSE).final?.headers ?? [];

  it('flags weak cookies', () => {
    const [cookie] = analyzeCookies(headers);
    expect(cookie?.name).toBe('session');
    expect(cookie?.issues).toEqual(['Missing Secure (can be sent over plain HTTP).', 'No SameSite attribute (browsers default to Lax).']);
    expect(analyzeCookies([{ name: 'Set-Cookie', value: 'a=1; Secure; HttpOnly; SameSite=Strict' }])[0]?.issues).toEqual([]);
    expect(analyzeCookies([{ name: 'Set-Cookie', value: 'a=1; HttpOnly; SameSite=None' }])[0]?.issues).toContain('SameSite=None requires Secure.');
  });

  it('checks security headers', () => {
    const checks = checkSecurityHeaders(headers);
    expect(checks.find((c) => c.header === 'strict-transport-security')?.present).toBe(true);
    expect(checks.find((c) => c.header === 'content-security-policy')?.present).toBe(false);
    expect(checks.find((c) => c.header.startsWith('x-frame-options'))?.present).toBe(false);
    expect(checkSecurityHeaders([{ name: 'Content-Security-Policy', value: "frame-ancestors 'none'" }]).at(-1)?.present).toBe(true);
  });

  it('lists CORS headers and summarizes caching', () => {
    expect(corsHeaders(headers)).toEqual([{ name: 'access-control-allow-origin', value: '*' }]);
    expect(summarizeCaching(headers).summary).toBe('Cacheable for 60 s (browser only).');
    expect(summarizeCaching([{ name: 'Cache-Control', value: 'no-store' }]).summary).toBe('Never stored by caches.');
    expect(summarizeCaching([{ name: 'ETag', value: '"x"' }]).summary).toContain('heuristically');
    expect(summarizeCaching([]).summary).toBe('No caching headers.');
  });
});
