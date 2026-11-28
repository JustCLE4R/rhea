import { describe, expect, it } from 'vitest';
import {
  computeAll,
  computeHash,
  crc32,
  formatDigest,
  hmacMd5,
  matchesExpected,
  md5,
  textToBytes,
  toBase64,
  toHex,
} from './logic';

const hex = (bytes: Uint8Array) => toHex(bytes);
const QUICK_FOX = 'The quick brown fox jumps over the lazy dog';

describe('md5 (RFC 1321 test suite)', () => {
  it.each([
    ['', 'd41d8cd98f00b204e9800998ecf8427e'],
    ['a', '0cc175b9c0f1b6a831c399e269772661'],
    ['abc', '900150983cd24fb0d6963f7d28e17f72'],
    ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
    ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'],
    ['12345678901234567890123456789012345678901234567890123456789012345678901234567890', '57edf4a22be3c955ac49da2e2107b67a'],
  ])('md5(%j)', (input, expected) => {
    expect(hex(md5(textToBytes(input)))).toBe(expected);
  });

  it('handles inputs around the 56/64-byte padding boundary', () => {
    expect(hex(md5(textToBytes('a'.repeat(55))))).toBe('ef1772b6dff9a122358552954ad0df65');
    expect(hex(md5(textToBytes('a'.repeat(64))))).toBe('014842d480b571495a4a0363793f7367');
  });
});

describe('hmacMd5 (RFC 2202)', () => {
  it('matches RFC 2202 test case 2', () => {
    expect(hex(hmacMd5(textToBytes('Jefe'), textToBytes('what do ya want for nothing?')))).toBe(
      '750c783e6ab0b503eaa86e310a5db738',
    );
  });

  it('hashes keys longer than the block size', () => {
    const key = new Uint8Array(80).fill(0xaa);
    expect(hex(hmacMd5(key, textToBytes('Test Using Larger Than Block-Size Key - Hash Key First')))).toBe(
      '6b1ab7fe4bd7bf8f0b62e6ce61b9d0cd',
    );
  });
});

describe('crc32', () => {
  it.each([
    ['', '00000000'],
    ['abc', '352441c2'],
    ['123456789', 'cbf43926'],
    [QUICK_FOX, '414fa339'],
  ])('crc32(%j)', (input, expected) => {
    expect(hex(crc32(textToBytes(input)))).toBe(expected);
  });
});

describe('computeHash (Web Crypto)', () => {
  it.each([
    ['SHA-1', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
    ['SHA-256', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'SHA-384',
      'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    ],
    [
      'SHA-512',
      'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    ],
  ] as const)('%s("abc")', async (algorithm, expected) => {
    expect(hex(await computeHash(algorithm, textToBytes('abc')))).toBe(expected);
  });

  it('computes HMAC-SHA256 and HMAC-MD5', async () => {
    const key = textToBytes('key');
    const data = textToBytes(QUICK_FOX);
    expect(hex(await computeHash('SHA-256', data, key))).toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
    expect(hex(await computeHash('MD5', data, key))).toBe('80070713463e7749b90c2dc24911e275');
  });

  it('rejects HMAC for CRC32', async () => {
    await expect(computeHash('CRC32', textToBytes('x'), textToBytes('k'))).rejects.toThrow(/no HMAC/);
  });
});

describe('computeAll', () => {
  it('returns every algorithm and reports per-row errors', async () => {
    const results = await computeAll(textToBytes('abc'), textToBytes('k'));
    expect(results.map((row) => row.algorithm)).toEqual(['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'CRC32']);
    expect(results.find((row) => row.algorithm === 'CRC32')?.error).toMatch(/no HMAC/);
    expect(results.filter((row) => row.bytes)).toHaveLength(5);
  });

  it('hashes UTF-8 text consistently', async () => {
    const [row] = await computeAll(textToBytes('héllo 🚀'), undefined, ['SHA-256']);
    expect(row?.bytes).toHaveLength(32);
  });
});

describe('formatting & comparison', () => {
  const digest = md5(textToBytes('abc'));

  it('formats hex (upper/lower) and Base64', () => {
    expect(formatDigest(digest, 'hex')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(formatDigest(digest, 'hex', true)).toBe('900150983CD24FB0D6963F7D28E17F72');
    expect(formatDigest(digest, 'base64')).toBe(toBase64(digest));
    expect(toBase64(digest)).toBe('kAFQmDzST7DWlj99KOF/cg==');
  });

  it('matches expected values case- and whitespace-insensitively', () => {
    expect(matchesExpected(digest, ' 900150983CD24FB0 D6963F7D28E17F72 ')).toBe(true);
    expect(matchesExpected(digest, 'kAFQmDzST7DWlj99KOF/cg==')).toBe(true);
    expect(matchesExpected(digest, 'deadbeef')).toBe(false);
    expect(matchesExpected(digest, '')).toBe(false);
  });
});
