import { describe, expect, it } from 'vitest';
import {
  buildChmodShellCommand,
  chmodStateToOctal,
  chmodStateToSymbolic,
  getChmodSecurityWarning,
  parseOctalChmod,
  parseSymbolicChmod,
} from './logic';

describe('chmod-calculator logic', () => {
  it('round-trips octal and symbolic modes including setuid (s/S), setgid (s/S), and sticky (t/T)', () => {
    const cases: [string, string][] = [
      ['755', 'rwxr-xr-x'],
      ['644', 'rw-r--r--'],
      ['600', 'rw-------'],
      ['4755', 'rwsr-xr-x'],
      ['4644', 'rwSr--r--'],
      ['2775', 'rwxrwsr-x'],
      ['2664', 'rw-rwSr--'],
      ['1777', 'rwxrwxrwt'],
      ['1776', 'rwxrwxrwT'],
    ];

    for (const [octal, symbolic] of cases) {
      const fromOctal = parseOctalChmod(octal);
      expect(fromOctal.error).toBeNull();
      if (!fromOctal.state) continue;
      expect(chmodStateToSymbolic(fromOctal.state)).toBe(symbolic);
      expect(chmodStateToOctal(fromOctal.state).compactOctal).toBe(octal);

      const fromSym = parseSymbolicChmod(symbolic);
      expect(fromSym.error).toBeNull();
      if (!fromSym.state) continue;
      expect(chmodStateToOctal(fromSym.state).compactOctal).toBe(octal);
    }

    // Accepts 10-char `ls -l` output with leading directory `d`
    const dirSym = parseSymbolicChmod('drwxr-xr-x');
    expect(dirSym.error).toBeNull();
    expect(dirSym.state && chmodStateToOctal(dirSym.state).compactOctal).toBe('755');
  });

  it('builds safe shell commands and surfaces world-writable / setuid warnings', () => {
    const mode755 = parseOctalChmod('755').state;
    if (!mode755) throw new Error('expected state');
    expect(buildChmodShellCommand(mode755, 'deploy.sh', false)).toBe('chmod 755 deploy.sh');
    expect(buildChmodShellCommand(mode755, 'my folder/app', true)).toBe(
      "chmod -R 755 'my folder/app'",
    );

    const mode777 = parseOctalChmod('777').state;
    expect(mode777 && getChmodSecurityWarning(mode777)).toMatch(/World-writable/);

    const mode1777 = parseOctalChmod('1777').state;
    expect(mode1777 && getChmodSecurityWarning(mode1777)).toBeNull();
  });

  it('rejects malformed octal and symbolic inputs with specific error messages', () => {
    expect(parseOctalChmod('789').error).toMatch(/3 or 4 octal digits \(0–7\)/);
    expect(parseOctalChmod('').error).toMatch(/Enter a 3- or 4-digit octal mode/);
    expect(parseSymbolicChmod('rwx').error).toMatch(/must be 9 characters/);
    expect(parseSymbolicChmod('rwxr-xr-z').error).toMatch(/position 9/);
  });
});
