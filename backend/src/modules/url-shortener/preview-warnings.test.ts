import { describe, expect, it } from 'vitest';
import {
  BLOCKED_MESSAGE,
  classifyResource,
  computeWarnings,
  describeHost,
  hasRiskyExtension,
  isAttachment,
  isKnownShortener,
  KNOWN_SHORTENER_HOSTS,
  RISKY_EXTENSIONS,
  type FetchOutcome,
} from './preview-warnings';

const ok = (finalUrl: string, contentType: string | null = 'text/html; charset=utf-8', contentDisposition: string | null = null): FetchOutcome => ({ kind: 'ok', finalUrl, contentType, contentDisposition });
const codes = (target: string, outcome: FetchOutcome) => computeWarnings(target, outcome).map((w) => w.code);

describe('describeHost (IDN display and mixed scripts)', () => {
  it('leaves an ASCII host alone', () => {
    expect(describeHost('Example.COM.')).toMatchObject({ ascii: 'example.com', unicode: 'example.com', isIdn: false, mixedScript: false, isIp: false });
  });
  it('shows both forms of an international host', () => {
    const info = describeHost('xn--bcher-kva.example');
    expect(info).toMatchObject({ ascii: 'xn--bcher-kva.example', unicode: 'bücher.example', isIdn: true, mixedScript: false });
  });
  it('flags a label that mixes Latin with Cyrillic (a classic look-alike)', () => {
    // "аpple" with a Cyrillic "а" (U+0430)
    const host = new URL('https://аpple.com/').hostname;
    expect(host.startsWith('xn--')).toBe(true);
    expect(describeHost(host)).toMatchObject({ isIdn: true, mixedScript: true, unicode: 'аpple.com' });
  });
  it('does not flag a label that is wholly one non-Latin script', () => {
    expect(describeHost(new URL('https://пример.рф/').hostname).mixedScript).toBe(false);
  });
  it('flags Latin mixed with Greek', () => {
    expect(describeHost(new URL('https://gοogle.com/').hostname).mixedScript).toBe(true); // Greek omicron
  });
  it('recognises IP literals, with and without brackets', () => {
    expect(describeHost('203.0.113.5').isIp).toBe(true);
    expect(describeHost('[2001:db8::1]')).toMatchObject({ isIp: true, ascii: '2001:db8::1' });
  });
});

describe('helpers', () => {
  it('matches known shorteners exactly and by subdomain, not by suffix text', () => {
    expect(isKnownShortener('bit.ly')).toBe(true);
    expect(isKnownShortener('WWW.bit.ly')).toBe(true);
    expect(isKnownShortener('notbit.ly')).toBe(false);
    expect(isKnownShortener('bit.ly.evil.com')).toBe(false);
    for (const host of KNOWN_SHORTENER_HOSTS) expect(isKnownShortener(host), host).toBe(true);
  });
  it('detects every risky extension, case-insensitively and after decoding, ignoring the query', () => {
    for (const ext of RISKY_EXTENSIONS) expect(hasRiskyExtension(new URL(`https://example.com/files/setup${ext.toUpperCase()}?x=1`)), ext).toBe(true);
    expect(hasRiskyExtension(new URL('https://example.com/a%2Eexe'))).toBe(true);
    expect(hasRiskyExtension(new URL('https://example.com/readme.txt'))).toBe(false);
    expect(hasRiskyExtension(new URL('https://example.com/page?file=a.exe'))).toBe(false);
    expect(hasRiskyExtension(new URL('https://example.com/'))).toBe(false);
  });
  it('detects an attachment disposition', () => {
    expect(isAttachment('attachment; filename="a.pdf"')).toBe(true);
    expect(isAttachment('ATTACHMENT')).toBe(true);
    expect(isAttachment('inline')).toBe(false);
    expect(isAttachment(null)).toBe(false);
  });
  it('classifies the resource', () => {
    expect(classifyResource({ kind: 'ok', finalUrl: 'https://e.com/', contentType: 'text/html', contentDisposition: null })).toBe('page');
    expect(classifyResource({ kind: 'ok', finalUrl: 'https://e.com/', contentType: null, contentDisposition: null })).toBe('page');
    expect(classifyResource({ kind: 'ok', finalUrl: 'https://e.com/', contentType: 'application/pdf', contentDisposition: null })).toBe('other');
    expect(classifyResource({ kind: 'ok', finalUrl: 'https://e.com/', contentType: 'application/octet-stream', contentDisposition: null })).toBe('download');
  });
});

describe('computeWarnings: one test per row of the table', () => {
  it('a plain https page has no warnings', () => {
    expect(computeWarnings('https://example.com/a', ok('https://example.com/a'))).toEqual([]);
  });

  it('Not encrypted: an http: destination', () => {
    expect(codes('http://example.com/', ok('http://example.com/'))).toEqual(['not-encrypted']);
  });
  it('Not encrypted: an https destination that redirects to http:', () => {
    const list = computeWarnings('https://example.com/', ok('http://example.com/landing'));
    expect(list.map((w) => w.code)).toEqual(['not-encrypted']);
    expect(list[0]?.text).toContain('leads to');
  });

  it('Raw IP address', () => {
    expect(codes('https://203.0.113.9/login', ok('https://203.0.113.9/login'))).toEqual(['raw-ip']);
    expect(codes('https://[2001:db8::1]/', ok('https://[2001:db8::1]/'))).toEqual(['raw-ip']);
  });

  it('International domain (both forms are in the text)', () => {
    const list = computeWarnings('https://xn--bcher-kva.example/', ok('https://xn--bcher-kva.example/'));
    expect(list.map((w) => w.code)).toEqual(['international-domain']);
    expect(list[0]?.text).toContain('bücher.example');
    expect(list[0]?.text).toContain('xn--bcher-kva.example');
    expect(list[0]?.severity).toBe('warning');
  });
  it('International domain, stronger wording for mixed scripts', () => {
    const host = new URL('https://аpple.com/').hostname;
    const list = computeWarnings(`https://${host}/`, ok(`https://${host}/`));
    expect(list.map((w) => w.code)).toEqual(['mixed-script-domain']);
    expect(list[0]?.severity).toBe('danger');
    expect(list[0]?.text).toContain('different alphabets');
  });

  it('Goes somewhere else: the final host differs', () => {
    const list = computeWarnings('https://example.com/a', ok('https://other.example.net/b'));
    expect(list.map((w) => w.code)).toEqual(['goes-elsewhere']);
    expect(list[0]?.text).toContain('other.example.net');
  });
  it('Goes somewhere else: not for a www redirect or a path redirect on the same host', () => {
    expect(codes('https://example.com/', ok('https://www.example.com/'))).toEqual([]);
    expect(codes('https://example.com/a', ok('https://example.com/b'))).toEqual([]);
  });

  it('Another link shortener: as the destination, and as where a redirect ends', () => {
    expect(codes('https://bit.ly/abc', ok('https://bit.ly/abc'))).toEqual(['other-shortener']);
    expect(codes('https://example.com/r', ok('https://tinyurl.com/x'))).toEqual(['goes-elsewhere', 'other-shortener']);
  });

  it('File download: attachment header, download type, risky extension', () => {
    expect(codes('https://example.com/get', ok('https://example.com/get', 'application/pdf', 'attachment; filename=a.pdf'))).toContain('download');
    expect(codes('https://example.com/get', ok('https://example.com/get', 'application/octet-stream'))).toContain('download');
    expect(codes('https://example.com/get', ok('https://example.com/get', 'application/vnd.android.package-archive'))).toContain('download');
    expect(codes('https://example.com/get', ok('https://example.com/get', 'application/x-msdownload'))).toContain('download');
    expect(codes('https://example.com/get', ok('https://example.com/get', 'application/zip'))).toContain('download');
    expect(codes('https://example.com/a', ok('https://cdn.example.net/setup.exe', 'text/html'))).toContain('download');
    expect(computeWarnings('https://example.com/get', ok('https://example.com/get', 'application/octet-stream')).find((w) => w.code === 'download')?.severity).toBe('danger');
  });
  it('File download is separate from other non-HTML files, which only get a note', () => {
    const list = computeWarnings('https://example.com/doc', ok('https://example.com/doc', 'application/pdf'));
    expect(list.map((w) => w.code)).toEqual(['not-a-page']);
    expect(list[0]?.severity).toBe('info');
    expect(list[0]?.text).toContain('application/pdf');
  });

  it("Couldn't check: timeout, network error, an HTTP status, too large, too many redirects", () => {
    const failed = (reason: 'timeout' | 'network' | 'http' | 'too-large' | 'redirects', status: number | null = null): FetchOutcome => ({ kind: 'failed', reason, status, finalUrl: null });
    expect(computeWarnings('https://example.com/', failed('timeout'))[0]?.text).toContain('did not answer in time');
    expect(computeWarnings('https://example.com/', failed('network'))[0]?.text).toContain('could not be reached');
    expect(computeWarnings('https://example.com/', failed('http', 503))[0]?.text).toContain('status 503');
    expect(computeWarnings('https://example.com/', failed('http', 404))[0]?.text).toContain('status 404');
    expect(computeWarnings('https://example.com/', failed('too-large'))[0]?.text).toContain('too large');
    expect(computeWarnings('https://example.com/', failed('redirects'))[0]?.text).toContain('redirects too many times');
    for (const reason of ['timeout', 'network', 'http', 'too-large', 'redirects'] as const) expect(codes('https://example.com/', failed(reason, 500))).toEqual(['unchecked']);
  });
  it("Couldn't check: the preview fetch is switched off", () => {
    const list = computeWarnings('https://example.com/', { kind: 'disabled' });
    expect(list.map((w) => w.code)).toEqual(['unchecked']);
    expect(list[0]?.text).toContain('switched off');
  });
  it('URL-only warnings still apply when the page could not be checked', () => {
    expect(codes('http://203.0.113.9/', { kind: 'disabled' })).toEqual(['not-encrypted', 'raw-ip', 'unchecked']);
    expect(codes('https://bit.ly/x', { kind: 'failed', reason: 'timeout', status: null, finalUrl: null })).toEqual(['other-shortener', 'unchecked']);
  });
  it('a failed fetch that got redirected still reports where it ended', () => {
    expect(codes('https://example.com/', { kind: 'failed', reason: 'http', status: 404, finalUrl: 'https://other.example.net/gone' })).toEqual(['goes-elsewhere', 'unchecked']);
  });

  it('Blocked (hard stop): the only warning, with the fixed message', () => {
    const list = computeWarnings('http://203.0.113.9/', { kind: 'blocked', message: BLOCKED_MESSAGE });
    expect(list).toEqual([{ code: 'blocked', severity: 'danger', text: BLOCKED_MESSAGE }]);
  });

  it('combines rows in a stable order', () => {
    expect(codes('http://203.0.113.9/x', ok('http://203.0.113.9/x', 'application/octet-stream'))).toEqual(['not-encrypted', 'raw-ip', 'download']);
  });

  it('never throws on an unparseable URL', () => {
    expect(() => computeWarnings('not a url', ok('also not'))).not.toThrow();
    expect(computeWarnings('not a url', { kind: 'disabled' }).map((w) => w.code)).toEqual(['unchecked']);
  });
});
