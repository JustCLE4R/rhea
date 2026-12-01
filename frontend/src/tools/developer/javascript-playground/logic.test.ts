import { describe, expect, it } from 'vitest';
import { MAX_CODE_LENGTH, parseTimeout, SAMPLE_JS, statusText, validateCode } from './logic';

describe('validateCode', () => {
  it('asks for code when empty or whitespace', () => {
    expect(validateCode('')).toBe('Write some code to run.');
    expect(validateCode('  \n\t')).toBe('Write some code to run.');
  });

  it('accepts normal code, including the sample and Unicode', () => {
    expect(validateCode(SAMPLE_JS)).toBeNull();
    expect(validateCode('console.log("héllo 🌍")')).toBeNull();
  });

  it('rejects oversized code', () => {
    expect(validateCode('x'.repeat(MAX_CODE_LENGTH + 1))).toContain('longer than');
  });
});

describe('parseTimeout', () => {
  it('accepts values within bounds and falls back otherwise', () => {
    expect(parseTimeout('1000')).toBe(1000);
    expect(parseTimeout('30000')).toBe(30000);
    expect(parseTimeout('100')).toBe(5000);
    expect(parseTimeout('999999')).toBe(5000);
    expect(parseTimeout('nope')).toBe(5000);
  });
});

describe('statusText', () => {
  it('describes every status', () => {
    expect(statusText('idle', null)).toBe('Ready');
    expect(statusText('running', null)).toBe('Running…');
    expect(statusText('finished', 12)).toBe('Finished in 12 ms');
    expect(statusText('finished', null)).toBe('Finished');
    expect(statusText('timeout', null)).toBe('Stopped: time limit reached');
    expect(statusText('stopped', null)).toBe('Stopped');
  });
});
