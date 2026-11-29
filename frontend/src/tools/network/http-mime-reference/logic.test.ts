import { describe, expect, it } from 'vitest';
import {
  HTTP_STATUS_CODES,
  MIME_REGISTRY_COUNTS,
  filterHttpStatuses,
  filterMimeTypes,
  loadMimeTypes,
} from './logic';

describe('http-mime-reference logic', () => {
  it('covers the complete IANA HTTP status registry plus major vendor/CDN codes in ascending order', () => {
    expect(HTTP_STATUS_CODES.length).toBeGreaterThanOrEqual(95);
    const codes = HTTP_STATUS_CODES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toEqual([...codes].sort((a, b) => a - b));

    expect(codes).toContain(103); // Early Hints
    expect(codes).toContain(104); // Upload Resumption Supported
    expect(codes).toContain(208); // Already Reported
    expect(codes).toContain(226); // IM Used
    expect(codes).toContain(306); // Switch Proxy (Reserved)
    expect(codes).toContain(418); // I'm a Teapot
    expect(codes).toContain(425); // Too Early
    expect(codes).toContain(444); // Nginx No Response
    expect(codes).toContain(499); // Nginx Client Closed Request
    expect(codes).toContain(511); // Network Authentication Required
    expect(codes).toContain(522); // Cloudflare Connection Timed Out
    expect(codes).toContain(526); // Cloudflare Invalid SSL Certificate
  });

  it('filters HTTP status codes by 1xx–5xx category, official/unofficial scope, and vendor queries', () => {
    expect(filterHttpStatuses('', 'all', 'all')).toHaveLength(HTTP_STATUS_CODES.length);

    const official = filterHttpStatuses('', 'all', 'official');
    const unofficial = filterHttpStatuses('', 'all', 'unofficial');
    expect(official.length + unofficial.length).toBe(HTTP_STATUS_CODES.length);
    expect(official.every((e) => e.official)).toBe(true);
    expect(unofficial.every((e) => !e.official)).toBe(true);

    const cloudflare5xx = filterHttpStatuses('cloudflare', '5xx', 'unofficial');
    expect(cloudflare5xx.length).toBeGreaterThanOrEqual(8);

    const nginx = filterHttpStatuses('nginx 499', '4xx', 'all');
    expect(nginx).toHaveLength(1);
    expect(nginx[0]?.phrase).toBe('Client Closed Request');

    expect(filterHttpStatuses('zzz-nonexistent', 'all')).toEqual([]);
  });

  it('hydrates the complete IANA media-type registry across all 10 official trees with accurate summary counts', async () => {
    const entries = await loadMimeTypes();
    expect(entries).toHaveLength(MIME_REGISTRY_COUNTS.total);
    expect(entries.filter((e) => e.official)).toHaveLength(MIME_REGISTRY_COUNTS.official);
    expect(entries.filter((e) => !e.official)).toHaveLength(MIME_REGISTRY_COUNTS.unofficial);
    expect(entries.filter((e) => e.extensions.length > 0)).toHaveLength(
      MIME_REGISTRY_COUNTS.withExtensions,
    );

    const mimes = entries.map((e) => e.mime);
    expect(new Set(mimes).size).toBe(mimes.length);

    // Every official IANA top-level registry must be represented
    for (const tree of [
      'application',
      'audio',
      'font',
      'haptics',
      'image',
      'message',
      'model',
      'multipart',
      'text',
      'video',
    ] as const) {
      expect(entries.some((e) => e.group === tree && e.official)).toBe(true);
    }

    // Preserves IANA deprecation notices
    const obsoleteJs = entries.find((e) => e.mime === 'application/javascript');
    expect(obsoleteJs?.deprecated).toMatch(/text\/javascript/i);
  });

  it('searches and relevance-ranks MIME types by extension, subtype, Content-Type, scope, and extension presence', async () => {
    const entries = await loadMimeTypes();

    expect(filterMimeTypes(entries, '')).toHaveLength(entries.length);
    expect(filterMimeTypes(entries, '', { scope: 'official' })).toHaveLength(
      MIME_REGISTRY_COUNTS.official,
    );
    expect(filterMimeTypes(entries, '', { onlyWithExtensions: true })).toHaveLength(
      MIME_REGISTRY_COUNTS.withExtensions,
    );

    // Exact subtype/extension match ranks `application/json` #1 ahead of `application/3gpp-...+json`
    const jsonMatches = filterMimeTypes(entries, 'json');
    expect(jsonMatches[0]?.mime).toBe('application/json');

    const byDotExt = filterMimeTypes(entries, '.webp');
    expect(byDotExt[0]?.mime).toBe('image/webp');

    const byBareExt = filterMimeTypes(entries, 'wasm');
    expect(byBareExt[0]?.mime).toBe('application/wasm');

    const byMime = filterMimeTypes(entries, 'problem+json', { group: 'application' });
    expect(byMime[0]?.mime).toBe('application/problem+json');
    expect(byMime[0]?.description).toMatch(/RFC 9457/);

    const haptics = filterMimeTypes(entries, '', { group: 'haptics', scope: 'official' });
    expect(haptics.length).toBeGreaterThanOrEqual(3);
  });
});
