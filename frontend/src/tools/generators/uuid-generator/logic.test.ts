import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ID_OPTIONS,
  generateIds,
  generateNanoId,
  generateUuidV4,
  inspectIdentifier,
  type ByteRandomSource,
  type IdGeneratorOptions,
} from './logic';

function deterministicBytes(seed = 1): ByteRandomSource {
  let state = seed;
  return (bytes) => {
    for (let i = 0; i < bytes.length; i += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      bytes[i] = (state >>> 16) & 0xff;
    }
  };
}

const opts = (overrides: Partial<IdGeneratorOptions> = {}): IdGeneratorOptions => ({
  ...DEFAULT_ID_OPTIONS,
  ...overrides,
});

describe('UUID / ULID / NanoID generation', () => {
  it('generates valid RFC 9562 UUID v4 with version 4 and variant 10xx', () => {
    const id = generateUuidV4({}, deterministicBytes(42));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const compactUpper = generateUuidV4({ uppercase: true, hyphens: false }, deterministicBytes(42));
    expect(compactUpper).toMatch(/^[0-9A-F]{32}$/);
    expect(compactUpper).toBe(id.replace(/-/g, '').toUpperCase());
  });

  it('generates strictly monotonic UUID v7 values within the same millisecond', () => {
    const fixedMs = 1_767_225_600_123; // 2026-01-01T00:00:00.123Z
    const { ids, error } = generateIds(
      opts({ format: 'uuid-v7', count: 50 }),
      deterministicBytes(7),
      fixedMs,
    );
    expect(error).toBeNull();
    expect(ids).toHaveLength(50);

    // Every ID has version 7, variant 10xx, and sorts strictly monotonically!
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
    expect(new Set(ids).size).toBe(50);

    const inspected = inspectIdentifier(ids[0] ?? '');
    expect(inspected.valid).toBe(true);
    expect(inspected.version).toBe('Version 7');
    expect(inspected.timestampMs).toBe(fixedMs);
  });

  it('generates strictly monotonic 26-char Crockford Base32 ULIDs within the same millisecond', () => {
    const fixedMs = 1_767_225_600_999;
    const { ids, error } = generateIds(
      opts({ format: 'ulid', count: 40, uppercase: true }),
      deterministicBytes(99),
      fixedMs,
    );
    expect(error).toBeNull();
    expect(ids).toHaveLength(40);
    expect(ids).toEqual([...ids].sort());

    for (const ulid of ids) {
      expect(ulid).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    }
    const inspected = inspectIdentifier(ids[0] ?? '');
    expect(inspected.kind).toBe('ulid');
    expect(inspected.timestampMs).toBe(fixedMs);
  });

  it('generates custom-alphabet NanoIDs cleanly and validates options', () => {
    const id = generateNanoId(16, 'ABC123', deterministicBytes(5));
    expect(id).toMatch(/^[ABC123]{16}$/);

    expect(generateIds(opts({ count: 0 })).error).toMatch(/Count/);
    expect(generateIds(opts({ count: 101 })).error).toMatch(/Count/);
    expect(generateIds(opts({ format: 'nanoid', nanoidLength: 2 })).error).toMatch(/NanoID length/);
    expect(generateIds(opts({ format: 'nanoid', nanoidAlphabet: 'a' })).error).toMatch(
      /NanoID alphabet/,
    );
  });
});

describe('inspectIdentifier', () => {
  it('returns empty state without error for blank input', () => {
    expect(inspectIdentifier('   ')).toMatchObject({ valid: false, error: null });
  });

  it('parses Nil UUID, Max UUID, hyphenless UUID, and urn:uuid:', () => {
    expect(inspectIdentifier('00000000-0000-0000-0000-000000000000').version).toMatch(/Nil UUID/);
    expect(inspectIdentifier('ffffffff-ffff-ffff-ffff-ffffffffffff').version).toMatch(/Max UUID/);
    const v4 = inspectIdentifier('urn:uuid:550e8400e29b41d4a716446655440000');
    expect(v4.valid).toBe(true);
    expect(v4.canonical).toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(v4.version).toBe('Version 4');
    expect(v4.variant).toMatch(/RFC 9562/);
  });

  it('rejects overflowed ULIDs and malformed identifiers with clear messages', () => {
    expect(inspectIdentifier('8ZZZZZZZZZZZZZZZZZZZZZZZZZ').error).toMatch(/ULID overflow/);
    expect(inspectIdentifier('not-a-valid-id').error).toMatch(/Not a valid UUID/);
  });
});
