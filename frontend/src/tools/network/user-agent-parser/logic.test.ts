import { describe, expect, it } from 'vitest';
import { SAMPLE_USER_AGENTS, parseUserAgent } from './logic';

describe('user-agent-parser logic', () => {
  it('detects desktop Chrome/Firefox, mobile iOS Safari, bots, and CLI clients accurately', () => {
    const winChrome = parseUserAgent(SAMPLE_USER_AGENTS[0]?.ua ?? '');
    expect(winChrome.data?.browser).toEqual({ name: 'Chrome', version: '134.0.0.0' });
    expect(winChrome.data?.engine.name).toBe('Blink');
    expect(winChrome.data?.os).toEqual({ name: 'Windows', version: '10 / 11' });
    expect(winChrome.data?.deviceType).toBe('Desktop');
    expect(winChrome.data?.cpuArch).toBe('x86_64 (64-bit)');

    const iosSafari = parseUserAgent(SAMPLE_USER_AGENTS[1]?.ua ?? '');
    expect(iosSafari.data?.browser).toEqual({ name: 'Safari', version: '18.3' });
    expect(iosSafari.data?.engine.name).toBe('WebKit');
    expect(iosSafari.data?.os).toEqual({ name: 'iOS', version: '18.3' });
    expect(iosSafari.data?.deviceType).toBe('Mobile');

    const googlebot = parseUserAgent(SAMPLE_USER_AGENTS[3]?.ua ?? '');
    expect(googlebot.data?.browser).toEqual({ name: 'Googlebot', version: '2.1' });
    expect(googlebot.data?.deviceType).toBe('Bot / Crawler');

    const curl = parseUserAgent('curl/8.11.1');
    expect(curl.data?.browser).toEqual({ name: 'curl', version: '8.11.1' });
    expect(curl.data?.deviceType).toBe('CLI / HTTP Client');
  });

  it('distinguishes Edge from Chrome and handles empty or oversized strings safely', () => {
    const edge = parseUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36 Edg/133.0.3065.59',
    );
    expect(edge.data?.browser.name).toBe('Microsoft Edge');
    expect(edge.data?.os.name).toBe('macOS');

    expect(parseUserAgent('   ')).toEqual({ data: null, error: null });
    expect(parseUserAgent('x'.repeat(2500)).error).toMatch(/exceeds 2,048 characters/);
  });
});
