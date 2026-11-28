import { describe, expect, it } from 'vitest';
import { DEFAULT_ENV_OPTIONS, SAMPLE_ENV, processEnv, type EnvFormatOptions } from './logic';

function run(input: string, overrides: Partial<EnvFormatOptions> = {}) {
  return processEnv(input, { ...DEFAULT_ENV_OPTIONS, ...overrides });
}

describe('processEnv', () => {
  it('returns empty output and no errors for empty or whitespace input', () => {
    expect(run('')).toEqual({
      output: '',
      errors: [],
      duplicates: [],
      keyCount: 0,
      uniqueKeyCount: 0,
    });
    expect(run('   \n  \t  ')).toEqual({
      output: '',
      errors: [],
      duplicates: [],
      keyCount: 0,
      uniqueKeyCount: 0,
    });
  });

  it('strips UTF-8 BOM and normalizes CRLF line endings', () => {
    const result = run('\uFEFFFOO = bar\r\nBAZ = "qux"\r\n');
    expect(result.errors).toEqual([]);
    expect(result.output).toBe('FOO=bar\nBAZ="qux"');
  });

  it('strips leading export keyword and preserves comments and blank lines', () => {
    const input = '# Database\nexport DB_HOST=localhost\n\n# App\nPORT=3000 # http port';
    const result = run(input);
    expect(result.errors).toEqual([]);
    expect(result.output).toBe('# Database\nDB_HOST=localhost\n\n# App\nPORT=3000 # http port');
  });

  it('sorts keys alphabetically while keeping attached doc comments', () => {
    const input = '# Zebra setting\nZEBRA=1\n\n# Alpha setting\nALPHA=2\nMIDDLE=3';
    const result = run(input, { sortKeys: true });
    expect(result.output).toBe('# Alpha setting\nALPHA=2\nMIDDLE=3\n\n# Zebra setting\nZEBRA=1');
  });

  it('detects duplicate keys with exact line numbers and supports deduplication modes', () => {
    const input = 'API_URL=https://dev.local\nPORT=8080\nAPI_URL=https://prod.local\nPORT=9090';
    const keepAll = run(input, { deduplicate: 'keep-all' });
    expect(keepAll.duplicates).toEqual([
      { key: 'API_URL', line: 3, firstLine: 1 },
      { key: 'PORT', line: 4, firstLine: 2 },
    ]);
    expect(keepAll.keyCount).toBe(4);
    expect(keepAll.uniqueKeyCount).toBe(2);
    expect(keepAll.output.split('\n')).toHaveLength(4);

    const keepLast = run(input, { deduplicate: 'keep-last' });
    expect(keepLast.output).toBe('API_URL=https://prod.local\nPORT=9090');

    const keepFirst = run(input, { deduplicate: 'keep-first' });
    expect(keepFirst.output).toBe('API_URL=https://dev.local\nPORT=8080');
  });

  it('generates safe .env.example with values stripped or replaced by placeholders', () => {
    const input = '# Secrets\nDATABASE_URL="postgres://u:p@host/db"\nAPI_SECRET=\'top#secret\' # keep safe';
    const emptyExample = run(input, { mode: 'example', exampleStyle: 'empty' });
    expect(emptyExample.output).toBe('# Secrets\nDATABASE_URL=\nAPI_SECRET= # keep safe');
    expect(emptyExample.output).not.toContain('postgres');
    expect(emptyExample.output).not.toContain('top#secret');

    const placeholderExample = run(input, { mode: 'example', exampleStyle: 'placeholder' });
    expect(placeholderExample.output).toBe(
      '# Secrets\nDATABASE_URL=<database_url>\nAPI_SECRET=<api_secret> # keep safe',
    );
  });

  it('strips comments when stripComments is enabled', () => {
    const input = '# Header\nFOO=bar # inline\n\n# Footer';
    const result = run(input, { stripComments: true });
    expect(result.output).toBe('FOO=bar');
  });

  it('handles hashes inside quoted values vs inline comments', () => {
    const input = 'COLOR="#ff00aa" # brand pink\nRAW=\'a # not a comment\'\nPLAIN=value # real comment';
    const result = run(input);
    expect(result.errors).toEqual([]);
    expect(result.output).toBe(
      'COLOR="#ff00aa" # brand pink\nRAW=\'a # not a comment\'\nPLAIN=value # real comment',
    );
  });

  it('handles __proto__ and constructor keys safely without prototype pollution', () => {
    const result = run('__proto__=polluted\nconstructor=safe', {
      deduplicate: 'keep-last',
      sortKeys: true,
    });
    expect(result.errors).toEqual([]);
    expect(result.uniqueKeyCount).toBe(2);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each([
    ['NO_EQUALS_HERE', /Line 1: Missing '=' in assignment/],
    ['=missing_key', /Line 1: Missing variable name before '='/],
    ['123_INVALID=val', /Line 1: Invalid variable name '123_INVALID'/],
    ['BAD-HYPHEN=val', /Line 1: Invalid variable name 'BAD-HYPHEN'/],
    ['SECRET="unterminated', /Line 1: Unterminated double-quoted value for 'SECRET'/],
    ["SECRET='unterminated", /Line 1: Unterminated single-quoted value for 'SECRET'/],
    ['SECRET="closed" trailing', /Line 1: Unexpected characters after closing quote for 'SECRET'/],
  ])('reports syntax error for %j', (badInput, pattern) => {
    const result = run(badInput);
    expect(result.output).toBe('');
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(pattern);
  });

  it('processes SAMPLE_ENV cleanly and flags its duplicate PORT key', () => {
    const result = run(SAMPLE_ENV);
    expect(result.errors).toEqual([]);
    expect(result.duplicates).toEqual([{ key: 'PORT', line: 14, firstLine: 3 }]);
  });
});
