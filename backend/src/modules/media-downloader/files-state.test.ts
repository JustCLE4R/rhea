import { describe, expect, it } from 'vitest';
import { buildDownloadFileName, contentDisposition, mimeTypeForExtension, parseRange, sanitizeFileBaseName } from './files';
import { allowedSources, assertTransition, canTransition } from './job-state';
import { detectPlatformFromHost, isGenericExtractor, platformFromExtractor } from './platforms';

describe('sanitizeFileBaseName', () => {
  it.each([
    ['../../etc/passwd', 'etc passwd'],
    ['..\\..\\windows\\system32', 'windows system32'],
    ['  .hidden  ', 'hidden'],
    ['a/b:c*d?e"f<g>h|i', 'a b c d e f g h i'],
    ['bad\u0000null\u0007bell', 'badnullbell'],
    ['evil‮gnp.exe', 'evilgnp.exe'], // bidi override removed
    ['CON', 'download'],
    ['', 'download'],
    [null, 'download'],
    ['...', 'download'],
    ['Café — résumé 日本語 🎬', 'Café — résumé 日本語 🎬'],
  ])('%j → %j', (input, expected) => {
    expect(sanitizeFileBaseName(input)).toBe(expected);
  });

  it('bounds the length in UTF-8 bytes without splitting characters', () => {
    const name = sanitizeFileBaseName('日'.repeat(200));
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(150);
    expect(name).toBe('日'.repeat(50));
  });

  it('builds download names from untrusted titles and our own extension', () => {
    expect(buildDownloadFileName('My/Video', 'MP4')).toBe('My Video.mp4');
    expect(buildDownloadFileName(null, 'm4a')).toBe('download.m4a');
    expect(buildDownloadFileName('x', '../sh')).toBe('x.sh');
  });
});

describe('contentDisposition', () => {
  it('produces an ASCII fallback and an RFC 5987 UTF-8 name, with no header injection', () => {
    const header = contentDisposition('Café "quoted"; x.mp4');
    expect(header).toBe(`attachment; filename="Cafe _quoted__ x.mp4"; filename*=UTF-8''Caf%C3%A9%20%22quoted%22%3B%20x.mp4`);
    expect(contentDisposition('a\r\nSet-Cookie: x.mp4')).not.toMatch(/[\r\n]/);
  });
});

describe('mime types', () => {
  it('maps known extensions and defaults to octet-stream', () => {
    expect(mimeTypeForExtension('MP4')).toBe('video/mp4');
    expect(mimeTypeForExtension('m4a')).toBe('audio/mp4');
    expect(mimeTypeForExtension('srt')).toBe('application/x-subrip');
    expect(mimeTypeForExtension('exe')).toBe('application/octet-stream');
  });
});

describe('parseRange', () => {
  it.each([
    [undefined, null],
    ['bytes=0-99', { start: 0, end: 99 }],
    ['bytes=100-', { start: 100, end: 999 }],
    ['bytes=-100', { start: 900, end: 999 }],
    ['bytes=900-5000', { start: 900, end: 999 }],
    ['bytes=1000-', 'invalid'],
    ['bytes=5-1', 'invalid'],
    ['bytes=0-1,5-6', 'invalid'],
    ['items=0-1', 'invalid'],
    ['bytes=-0', 'invalid'],
  ])('%s', (header, expected) => {
    expect(parseRange(header, 1000)).toEqual(expected);
  });
});

describe('job state machine', () => {
  it('allows the happy path and terminal transitions', () => {
    expect(canTransition('queued', 'inspecting')).toBe(true);
    expect(canTransition('inspecting', 'downloading')).toBe(true);
    expect(canTransition('downloading', 'processing')).toBe(true);
    expect(canTransition('processing', 'downloading')).toBe(true); // second stream after a postprocessor
    expect(canTransition('processing', 'completed')).toBe(true);
    expect(canTransition('completed', 'expired')).toBe(true);
    expect(canTransition('downloading', 'cancelled')).toBe(true);
  });

  it.each([
    ['completed', 'downloading'],
    ['failed', 'queued'],
    ['cancelled', 'completed'],
    ['expired', 'completed'],
    ['queued', 'completed'],
    ['completed', 'failed'],
  ] as const)('rejects %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    expect(() => assertTransition(from, to)).toThrow('Invalid job transition');
  });

  it('derives conditional-update sources', () => {
    expect(allowedSources('cancelled').sort()).toEqual(['downloading', 'inspecting', 'processing', 'queued']);
    expect(allowedSources('expired')).toEqual(['completed']);
  });
});

describe('platform detection', () => {
  it('detects platforms by host and extractor key', () => {
    expect(detectPlatformFromHost('m.youtube.com')?.id).toBe('youtube');
    expect(detectPlatformFromHost('www.x.com')?.id).toBe('x');
    expect(detectPlatformFromHost('evilyoutube.com')).toBeNull();
    expect(platformFromExtractor('YoutubeShorts')).toEqual({ id: 'youtube', name: 'YouTube' });
    expect(platformFromExtractor('Twitter')).toEqual({ id: 'x', name: 'X (Twitter)' });
    expect(platformFromExtractor('NhkVod')).toEqual({ id: 'nhkvod', name: 'NhkVod' });
    expect(isGenericExtractor('Generic')).toBe(true);
    expect(isGenericExtractor('Youtube')).toBe(false);
  });
});
