import { describe, expect, it } from 'vitest';
import {
  MAX_SPLIT_SUBNETS,
  calculateIpv4Subnet,
  formatSplitSubnetsCsv,
  netmaskToPrefix,
  splitIpv4Subnet,
} from './logic';

describe('cidr-subnet-calculator logic', () => {
  it('computes standard /24, /0, /31 (RFC 3021), and /32 subnet boundaries accurately', () => {
    const c24 = calculateIpv4Subnet('192.168.1.10/24');
    expect(c24.error).toBeNull();
    expect(c24.data?.networkAddress).toBe('192.168.1.0');
    expect(c24.data?.broadcastAddress).toBe('192.168.1.255');
    expect(c24.data?.firstUsableHost).toBe('192.168.1.1');
    expect(c24.data?.lastUsableHost).toBe('192.168.1.254');
    expect(c24.data?.totalAddresses).toBe(256);
    expect(c24.data?.usableHosts).toBe(254);
    expect(c24.data?.subnetMask).toBe('255.255.255.0');
    expect(c24.data?.wildcardMask).toBe('0.0.0.255');
    expect(c24.data?.isPrivate).toBe(true);
    expect(c24.data?.scope).toMatch(/RFC 1918/);

    // /0 edge case (must equal 4,294,967,296, never negative due to signed 32-bit overflow)
    const c0 = calculateIpv4Subnet('10.20.30.40/0');
    expect(c0.error).toBeNull();
    expect(c0.data?.networkAddress).toBe('0.0.0.0');
    expect(c0.data?.broadcastAddress).toBe('255.255.255.255');
    expect(c0.data?.totalAddresses).toBe(4_294_967_296);
    expect(c0.data?.usableHosts).toBe(4_294_967_294);

    // /31 RFC 3021 point-to-point link
    const c31 = calculateIpv4Subnet('172.16.0.9/31');
    expect(c31.error).toBeNull();
    expect(c31.data?.usableHosts).toBe(2);
    expect(c31.data?.firstUsableHost).toBe('172.16.0.8');
    expect(c31.data?.lastUsableHost).toBe('172.16.0.9');
    expect(c31.data?.note).toMatch(/RFC 3021/);

    // /32 single host route
    const c32 = calculateIpv4Subnet('8.8.8.8/32');
    expect(c32.error).toBeNull();
    expect(c32.data?.usableHosts).toBe(1);
    expect(c32.data?.firstUsableHost).toBe('8.8.8.8');
    expect(c32.data?.lastUsableHost).toBe('8.8.8.8');
    expect(c32.data?.scope).toMatch(/Public/);
  });

  it('detects special IPv4 scopes (Loopback, Link-Local, CGNAT) and dotted netmasks', () => {
    expect(calculateIpv4Subnet('127.0.0.1/8').data?.scope).toMatch(/Loopback/);
    expect(calculateIpv4Subnet('169.254.10.5/16').data?.scope).toMatch(/Link-Local/);
    expect(calculateIpv4Subnet('100.64.0.1/10').data?.scope).toMatch(/Carrier-Grade NAT/);
    expect(netmaskToPrefix('255.255.252.0')).toEqual({ prefix: 22, error: null });
    expect(calculateIpv4Subnet('10.0.5.9/255.255.252.0').data?.cidrNotation).toBe('10.0.4.0/22');
  });

  it('splits subnets accurately, caps huge splits at MAX_SPLIT_SUBNETS, and exports CSV', () => {
    const base = calculateIpv4Subnet('192.168.10.0/24');
    const split26 = splitIpv4Subnet(base.data?.networkUint32 ?? 0, 24, 26);
    expect(split26.error).toBeNull();
    expect(split26.totalSubnets).toBe(4);
    expect(split26.truncated).toBe(false);
    expect(split26.rows.map((r) => r.cidr)).toEqual([
      '192.168.10.0/26',
      '192.168.10.64/26',
      '192.168.10.128/26',
      '192.168.10.192/26',
    ]);

    // Huge split (/8 -> /24 = 65,536 subnets) must cap at 256 immediately
    const huge = splitIpv4Subnet(0x0a000000, 8, 24);
    expect(huge.totalSubnets).toBe(65_536);
    expect(huge.rows).toHaveLength(MAX_SPLIT_SUBNETS);
    expect(huge.truncated).toBe(true);

    const csv = formatSplitSubnetsCsv(split26.rows);
    expect(csv).toContain('1,192.168.10.0/26,192.168.10.0,192.168.10.1,192.168.10.62');
  });

  it('returns empty output on blank input and exact error messages on malformed inputs', () => {
    expect(calculateIpv4Subnet('   ')).toEqual({ data: null, error: null });
    expect(calculateIpv4Subnet('192.168.1.999/24').error).toMatch(/Octet 4 \("999"\) must be between 0 and 255/);
    expect(calculateIpv4Subnet('192.168.01.1/24').error).toMatch(/leading zero/);
    expect(calculateIpv4Subnet('10.0.0.1/33').error).toMatch(/out of range/);
    expect(calculateIpv4Subnet('10.0.0.1/255.0.255.0').error).toMatch(/not a contiguous CIDR mask/);
  });
});
