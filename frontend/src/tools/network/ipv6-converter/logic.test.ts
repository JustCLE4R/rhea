import { describe, expect, it } from 'vitest';
import { analyzeIpv6 } from './logic';

describe('ipv6-converter logic', () => {
  it('enforces strict RFC 5952 compression rules (single zero kept, longest run, leftmost tie-break, lowercase)', () => {
    // RFC 5952 §4.2.2: single 16-bit 0 field MUST NOT be shortened to ::
    const singleZero = analyzeIpv6('2001:0DB8:0000:0001:0001:0001:0001:0001');
    expect(singleZero.error).toBeNull();
    expect(singleZero.data?.compressed).toBe('2001:db8:0:1:1:1:1:1');

    // RFC 5952 §4.2.1: longest run wins over earlier shorter run
    const longestWins = analyzeIpv6('2001:db8:0:0:1:0:0:0');
    expect(longestWins.data?.compressed).toBe('2001:db8:0:0:1::');

    // RFC 5952 §4.2.3: leftmost run wins ties of equal length >= 2
    const tieBreak = analyzeIpv6('2001:0db8:0:0:1:0:0:1');
    expect(tieBreak.data?.compressed).toBe('2001:db8::1:0:0:1');
    expect(tieBreak.data?.expanded).toBe('2001:0db8:0000:0000:0001:0000:0000:0001');
  });

  it('supports IPv4-mapped IPv6, special scopes, and 128-bit BigInt subnet bounds', () => {
    const mapped = analyzeIpv6('::ffff:192.0.2.128/96');
    expect(mapped.error).toBeNull();
    expect(mapped.data?.ipv4Mapped).toBe('192.0.2.128');
    expect(mapped.data?.compressed).toBe('::ffff:c000:280');
    expect(mapped.data?.scope).toMatch(/IPv4-Mapped/);

    expect(analyzeIpv6('::1/128').data?.scope).toMatch(/Loopback/);
    expect(analyzeIpv6('::/128').data?.scope).toMatch(/Unspecified/);
    expect(analyzeIpv6('fe80::1%eth0/64').data?.scope).toMatch(/Link-Local/);
    expect(analyzeIpv6('fe80::1%eth0/64').data?.zoneId).toBe('eth0');
    expect(analyzeIpv6('fd12:3456:789a::1/48').data?.scope).toMatch(/Unique Local/);
    expect(analyzeIpv6('fd12:3456:789a::1/48').data?.slash64BlocksLabel).toBe('65,536 /64 networks');

    const global64 = analyzeIpv6('2606:4700:4700::1111/64');
    expect(global64.data?.scope).toMatch(/Global Unicast/);
    expect(global64.data?.subnetStartCompressed).toBe('2606:4700:4700::');
    expect(global64.data?.subnetEndExpanded).toBe(
      '2606:4700:4700:0000:ffff:ffff:ffff:ffff',
    );
  });

  it('returns empty output on blank input and rejects malformed IPv6 syntax cleanly', () => {
    expect(analyzeIpv6('  ')).toEqual({ data: null, error: null });
    expect(analyzeIpv6('2001::db8::1').error).toMatch(/More than one "::"/);
    expect(analyzeIpv6('2001:db8:zzzz::1').error).toMatch(/Invalid 16-bit hex group "zzzz"/);
    expect(analyzeIpv6('2001:db8::1/129').error).toMatch(/out of range/);
    expect(analyzeIpv6(':2001:db8::1').error).toMatch(/Invalid colon placement/);
  });
});
