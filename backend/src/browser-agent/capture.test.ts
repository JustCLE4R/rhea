import { describe, expect, it } from 'vitest';
import { safeEqual } from './auth';
import { launchArgs } from './capture';

describe('launchArgs (the browser\u2019s containment switches)', () => {
  const args = launchArgs({ proxyUrl: 'http://10.89.250.10:3128', noSandbox: false });

  it('sends every request through the egress proxy, loopback included', () => {
    expect(args).toContain('--proxy-server=http://10.89.250.10:3128');
    // `<-loopback>` removes Chromium's implicit "localhost never uses the proxy"; nothing else is exempt.
    expect(args).toContain('--proxy-bypass-list=<-loopback>');
    expect(args.filter((a) => a.startsWith('--proxy-bypass-list'))).toHaveLength(1);
  });

  it('makes any name the browser would resolve itself fail, except the proxy', () => {
    expect(args).toContain('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 10.89.250.10');
  });

  it('stops WebRTC from opening UDP paths around the proxy', () => {
    expect(args).toContain('--force-webrtc-ip-handling-policy=disable_non_proxied_udp');
    expect(args).toContain('--disable-quic');
  });

  it('keeps Chromium\u2019s own sandbox on unless asked', () => {
    expect(args).not.toContain('--no-sandbox');
    expect(launchArgs({ proxyUrl: 'http://10.89.250.10:3128', noSandbox: true })).toContain('--no-sandbox');
  });

  it('switches off the background network traffic a screenshot does not need', () => {
    for (const flag of ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-pings']) expect(args).toContain(flag);
  });
});

describe('safeEqual', () => {
  it('matches only the identical secret', () => {
    expect(safeEqual('a'.repeat(40), 'a'.repeat(40))).toBe(true);
    expect(safeEqual('a'.repeat(40), `${'a'.repeat(39)}b`)).toBe(false);
    expect(safeEqual('short', 'a'.repeat(40))).toBe(false);
    expect(safeEqual('', 'a')).toBe(false);
  });
});
