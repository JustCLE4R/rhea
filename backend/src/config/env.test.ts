import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

describe('parseEnv', () => {
  it('keeps the media downloader disabled by default with safe limits', () => {
    const env = parseEnv({});
    expect(env.MEDIA_DOWNLOADER_ENABLED).toBe(false);
    expect(env.MEDIA_DOWNLOADER_MAX_CONCURRENT_JOBS).toBe(2);
    expect(env.MEDIA_DOWNLOADER_EGRESS_PORTS).toEqual([80, 443]);
    expect(env.MEDIA_DOWNLOADER_FFMPEG_PATH).toBeNull();
  });

  it('requires DATABASE_URL and REDIS_URL when enabled', () => {
    expect(() => parseEnv({ MEDIA_DOWNLOADER_ENABLED: 'true' })).toThrow(/DATABASE_URL is required/);
    expect(() => parseEnv({ MEDIA_DOWNLOADER_ENABLED: 'true', DATABASE_URL: 'mysql://u:p@h:3306/tools_db' })).toThrow(/REDIS_URL is required/);
    const env = parseEnv({ MEDIA_DOWNLOADER_ENABLED: 'true', DATABASE_URL: 'mysql://u:p@h:3306/tools_db', REDIS_URL: 'redis://redis:6379' });
    expect(env.MEDIA_DOWNLOADER_ENABLED).toBe(true);
  });

  it('refuses the host minecraft database', () => {
    expect(() =>
      parseEnv({ MEDIA_DOWNLOADER_ENABLED: 'true', DATABASE_URL: 'mysql://u:p@h:3306/minecraft', REDIS_URL: 'redis://redis:6379' }),
    ).toThrow(/minecraft/);
  });

  it('validates numbers, booleans, paths and port lists', () => {
    expect(() => parseEnv({ MEDIA_DOWNLOADER_MAX_CONCURRENT_JOBS: '0' })).toThrow();
    expect(() => parseEnv({ MEDIA_DOWNLOADER_ENABLED: 'maybe' })).toThrow();
    expect(() => parseEnv({ MEDIA_DOWNLOADER_EGRESS_PORTS: '80,99999' })).toThrow();
    const env = parseEnv({ MEDIA_DOWNLOADER_FFMPEG_PATH: '/usr/bin/ffmpeg', MEDIA_DOWNLOADER_DENO_PATH: '  ', MEDIA_DOWNLOADER_EGRESS_PORTS: '443' });
    expect(env.MEDIA_DOWNLOADER_FFMPEG_PATH).toBe('/usr/bin/ffmpeg');
    expect(env.MEDIA_DOWNLOADER_DENO_PATH).toBeNull();
    expect(env.MEDIA_DOWNLOADER_EGRESS_PORTS).toEqual([443]);
  });
});

describe('URL_SHORTENER_PREVIEW_FETCH', () => {
  it('defaults to on and can be switched off', () => {
    expect(parseEnv({}).URL_SHORTENER_PREVIEW_FETCH).toBe(true);
    expect(parseEnv({ URL_SHORTENER_PREVIEW_FETCH: 'false' }).URL_SHORTENER_PREVIEW_FETCH).toBe(false);
    expect(parseEnv({ URL_SHORTENER_PREVIEW_FETCH: 'true' }).URL_SHORTENER_PREVIEW_FETCH).toBe(true);
    expect(() => parseEnv({ URL_SHORTENER_PREVIEW_FETCH: 'sometimes' })).toThrow();
  });
});
