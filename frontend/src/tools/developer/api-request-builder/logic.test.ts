import { describe, expect, it } from 'vitest';
import {
  buildRequest,
  buildUrl,
  createDefaultDraft,
  createSampleDraft,
  explainFailure,
  formatBody,
  isForbiddenHeader,
  languageForContentType,
  looksBinary,
  newRow,
  parseTimeout,
  type RequestDraft,
  statusTone,
  toCurl,
} from './logic';

const draft = (overrides: Partial<RequestDraft>): RequestDraft => ({ ...createDefaultDraft(), url: 'https://api.example.com/items', ...overrides });

describe('buildUrl', () => {
  it('returns nothing for empty input', () => {
    expect(buildUrl('', [])).toEqual({ url: null, error: null });
    expect(buildUrl('   ', [])).toEqual({ url: null, error: null });
  });

  it('adds https:// to bare hosts and merges enabled query params (keeping the existing query)', () => {
    const { url } = buildUrl('api.example.com/search?q=a b', [newRow('page', '2'), newRow('tag', 'x&y'), newRow('off', '1', false), newRow('', 'ignored')]);
    expect(url).toBe('https://api.example.com/search?q=a%20b&page=2&tag=x%26y');
  });

  it.each([
    ['ftp://example.com', 'Only http:// and https:// URLs are supported.'],
    ['https://user:pw@example.com', 'Put credentials in an Authorization header instead of the URL.'],
    ['http://exa mple.com', 'The URL is not valid.'],
  ])('rejects %s', (input, error) => {
    expect(buildUrl(input, []).error).toBe(error);
  });
});

describe('buildRequest', () => {
  it('requires a URL', () => {
    expect(buildRequest(draft({ url: '' })).errors).toEqual(['Enter a URL.']);
  });

  it('sends JSON bodies with a default Content-Type unless one is set', () => {
    const result = buildRequest(draft({ method: 'POST', bodyMode: 'json', body: '{"a":1}' }));
    expect(result.request).toEqual({ method: 'POST', url: 'https://api.example.com/items', headers: [['Content-Type', 'application/json']], body: '{"a":1}' });
    const custom = buildRequest(draft({ method: 'POST', bodyMode: 'json', body: '{}', headers: [newRow('content-type', 'application/vnd.api+json')] }));
    expect(custom.request?.headers).toEqual([['content-type', 'application/vnd.api+json']]);
  });

  it('reports invalid JSON bodies', () => {
    const result = buildRequest(draft({ method: 'POST', bodyMode: 'json', body: '{bad' }));
    expect(result.request).toBeNull();
    expect(result.errors[0]).toMatch(/^The JSON body is invalid/);
  });

  it('encodes form bodies', () => {
    const result = buildRequest(draft({ method: 'POST', bodyMode: 'form', formRows: [newRow('name', 'Ada L'), newRow('x', '1&2')] }));
    expect(result.request?.body).toBe('name=Ada+L&x=1%262');
    expect(result.request?.headers).toContainEqual(['Content-Type', 'application/x-www-form-urlencoded']);
  });

  it('drops bodies on GET/HEAD with a warning', () => {
    const result = buildRequest(draft({ method: 'GET', bodyMode: 'text', body: 'hi' }));
    expect(result.request?.body).toBeNull();
    expect(result.warnings[0]).toContain("can't have a body");
  });

  it('validates header names and values and warns about forbidden headers', () => {
    expect(buildRequest(draft({ headers: [newRow('Bad Header', 'x')] })).errors[0]).toBe('"Bad Header" is not a valid header name.');
    expect(buildRequest(draft({ headers: [newRow('X-Test', 'a\r\nInjected: 1')] })).errors[0]).toContain('line break');
    const forbidden = buildRequest(draft({ headers: [newRow('Cookie', 'a=1'), newRow('X-Ok', '1')] }));
    expect(forbidden.request?.headers).toEqual([['X-Ok', '1']]);
    expect(forbidden.warnings[0]).toContain('"Cookie"');
  });

  it('builds the sample request', () => {
    const result = buildRequest(createSampleDraft());
    expect(result.errors).toEqual([]);
    expect(result.request?.url).toBe('https://jsonplaceholder.typicode.com/posts?source=utilix');
  });
});

describe('isForbiddenHeader', () => {
  it.each([['Host', true], ['sec-fetch-mode', true], ['Proxy-Authorization', true], ['Authorization', false], ['X-Api-Key', false]])('%s → %s', (name, expected) => {
    expect(isForbiddenHeader(name)).toBe(expected);
  });
});

describe('toCurl', () => {
  it('quotes values safely for POSIX shells', () => {
    const curl = toCurl({ method: 'POST', url: 'https://x.dev/a?b=1', headers: [['X-Note', "it's"]], body: '{"q":"$(id)"}' });
    expect(curl).toBe("curl \\\n  -X \\\n  POST \\\n  'https://x.dev/a?b=1' \\\n  -H \\\n  'X-Note: it'\\''s' \\\n  --data-raw \\\n  '{\"q\":\"$(id)\"}'");
    expect(toCurl({ method: 'GET', url: 'https://x.dev', headers: [], body: null })).toBe("curl \\\n  'https://x.dev'");
    expect(toCurl({ method: 'HEAD', url: 'https://x.dev', headers: [], body: null })).toContain('-I');
  });
});

describe('response helpers', () => {
  it.each([
    ['application/json; charset=utf-8', 'json'],
    ['application/problem+json', 'json'],
    ['application/hal+json', 'json'],
    ['text/html', 'html'],
    ['application/atom+xml', 'xml'],
    ['text/xml', 'xml'],
    ['application/javascript', 'javascript'],
    ['text/css', 'css'],
    ['text/plain', 'plain'],
    [null, 'plain'],
  ] as const)('%s → %s', (type, language) => {
    expect(languageForContentType(type)).toBe(language);
  });

  it('pretty-prints JSON and leaves other bodies alone', () => {
    expect(formatBody('{"a":[1,2]}', 'json')).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(formatBody('{bad', 'json')).toBe('{bad');
    expect(formatBody('<p>x</p>', 'html')).toBe('<p>x</p>');
  });

  it('detects binary bodies', () => {
    expect(looksBinary('image/png', '')).toBe(true);
    expect(looksBinary('text/plain', 'hello')).toBe(false);
    expect(looksBinary(null, '���ab')).toBe(true);
  });

  it('classifies statuses', () => {
    expect([0, 101, 200, 304, 404, 503].map(statusTone)).toEqual(['opaque', 'info', 'success', 'redirect', 'client-error', 'server-error']);
  });

  it('explains failures, including mixed content and CORS', () => {
    expect(explainFailure('network', 'http://api.test', true)).toContain('mixed content');
    expect(explainFailure('network', 'https://api.test', true)).toContain('CORS');
    expect(explainFailure('timeout', null, true)).toContain('timeout');
  });

  it('parses timeouts defensively', () => {
    expect(parseTimeout('10000')).toBe(10000);
    expect(parseTimeout('5')).toBe(30000);
    expect(parseTimeout('abc')).toBe(30000);
  });
});
