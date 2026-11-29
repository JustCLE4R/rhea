/**
 * Pure bidirectional Linux `chmod` permission calculator (3×3 rwx + setuid/setgid/sticky
 * ↔ octal ↔ POSIX symbolic `ls -l` string + shell command builder).
 * No React, no DOM, never throws on user input.
 */

export interface RoleTriad {
  read: boolean;
  write: boolean;
  execute: boolean;
}

export interface SpecialBits {
  setuid: boolean;
  setgid: boolean;
  sticky: boolean;
}

export interface ChmodState {
  owner: RoleTriad;
  group: RoleTriad;
  other: RoleTriad;
  special: SpecialBits;
}

export interface ChmodPreset {
  octal: string;
  label: string;
  hint: string;
}

export const CHMOD_PRESETS: readonly ChmodPreset[] = [
  { octal: '600', label: '600 · Private key', hint: 'Owner read/write only (~/.ssh/id_ed25519)' },
  { octal: '644', label: '644 · Standard file', hint: 'Owner rw, everyone else read-only' },
  { octal: '700', label: '700 · Private dir/script', hint: 'Owner rwx only (~/.ssh)' },
  { octal: '755', label: '755 · Public dir/exec', hint: 'Owner rwx, group & public rx' },
  { octal: '775', label: '775 · Shared group', hint: 'Owner & group rwx, public rx' },
  { octal: '1777', label: '1777 · Sticky /tmp', hint: 'World-writable dir with deletion restricted to owner' },
];

export const DEFAULT_CHMOD_STATE: ChmodState = {
  owner: { read: true, write: true, execute: true },
  group: { read: true, write: false, execute: true },
  other: { read: true, write: false, execute: true },
  special: { setuid: false, setgid: false, sticky: false },
};

function triadToDigit(t: RoleTriad): number {
  return (t.read ? 4 : 0) + (t.write ? 2 : 0) + (t.execute ? 1 : 0);
}

function digitToTriad(digit: number): RoleTriad {
  return {
    read: (digit & 4) !== 0,
    write: (digit & 2) !== 0,
    execute: (digit & 1) !== 0,
  };
}

export function chmodStateToOctal(state: ChmodState): {
  compactOctal: string;
  fourDigitOctal: string;
} {
  const sp =
    (state.special.setuid ? 4 : 0) +
    (state.special.setgid ? 2 : 0) +
    (state.special.sticky ? 1 : 0);
  const u = triadToDigit(state.owner);
  const g = triadToDigit(state.group);
  const o = triadToDigit(state.other);
  const three = `${u}${g}${o}`;
  return {
    compactOctal: sp > 0 ? `${sp}${three}` : three,
    fourDigitOctal: `${sp}${three}`,
  };
}

/**
 * Formats POSIX 9-character symbolic string (`rwxr-xr-x`), honoring `s`/`S` (setuid/setgid)
 * and `t`/`T` (sticky bit) depending on whether the underlying execute bit is set.
 */
export function chmodStateToSymbolic(state: ChmodState): string {
  const uExec = state.special.setuid
    ? state.owner.execute
      ? 's'
      : 'S'
    : state.owner.execute
      ? 'x'
      : '-';

  const gExec = state.special.setgid
    ? state.group.execute
      ? 's'
      : 'S'
    : state.group.execute
      ? 'x'
      : '-';

  const oExec = state.special.sticky
    ? state.other.execute
      ? 't'
      : 'T'
    : state.other.execute
      ? 'x'
      : '-';

  const u = `${state.owner.read ? 'r' : '-'}${state.owner.write ? 'w' : '-'}${uExec}`;
  const g = `${state.group.read ? 'r' : '-'}${state.group.write ? 'w' : '-'}${gExec}`;
  const o = `${state.other.read ? 'r' : '-'}${state.other.write ? 'w' : '-'}${oExec}`;
  return `${u}${g}${o}`;
}

export function parseOctalChmod(raw: string): {
  state: ChmodState | null;
  error: string | null;
} {
  const trimmed = raw.trim().replace(/^0o/i, '');
  if (!trimmed) {
    return { state: null, error: 'Enter a 3- or 4-digit octal mode (e.g. 755 or 4755).' };
  }
  if (!/^[0-7]{3,4}$/.test(trimmed)) {
    return {
      state: null,
      error: `Invalid octal mode "${raw.trim()}": expected 3 or 4 octal digits (0–7).`,
    };
  }

  const padded = trimmed.padStart(4, '0');
  const sp = Number(padded[0]);
  const u = Number(padded[1]);
  const g = Number(padded[2]);
  const o = Number(padded[3]);

  return {
    state: {
      owner: digitToTriad(u),
      group: digitToTriad(g),
      other: digitToTriad(o),
      special: {
        setuid: (sp & 4) !== 0,
        setgid: (sp & 2) !== 0,
        sticky: (sp & 1) !== 0,
      },
    },
    error: null,
  };
}

export function parseSymbolicChmod(raw: string): {
  state: ChmodState | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { state: null, error: 'Enter a 9-character symbolic string (e.g. rwxr-xr-x).' };
  }

  // Allow optional 10th leading file-type char from `ls -l` output (`-`, `d`, `l`, `c`, `b`, `p`, `s`)
  const body =
    trimmed.length === 10 && /^[-dlcbps]/.test(trimmed) ? trimmed.slice(1) : trimmed;

  if (body.length !== 9) {
    return {
      state: null,
      error: `Symbolic mode "${trimmed}" must be 9 characters (or 10 with leading file type, e.g. -rwxr-xr-x).`,
    };
  }

  const validateRead = (ch: string, pos: number): { val: boolean; err: string | null } =>
    ch === 'r' || ch === '-'
      ? { val: ch === 'r', err: null }
      : { val: false, err: `Invalid character '${ch}' at position ${pos}: expected 'r' or '-'.` };

  const validateWrite = (ch: string, pos: number): { val: boolean; err: string | null } =>
    ch === 'w' || ch === '-'
      ? { val: ch === 'w', err: null }
      : { val: false, err: `Invalid character '${ch}' at position ${pos}: expected 'w' or '-'.` };

  const ur = validateRead(body[0] ?? '', 1);
  if (ur.err) return { state: null, error: ur.err };
  const uw = validateWrite(body[1] ?? '', 2);
  if (uw.err) return { state: null, error: uw.err };
  const uxChar = body[2] ?? '';
  if (!['x', '-', 's', 'S'].includes(uxChar)) {
    return {
      state: null,
      error: `Invalid character '${uxChar}' at position 3: expected 'x', '-', 's', or 'S'.`,
    };
  }

  const gr = validateRead(body[3] ?? '', 4);
  if (gr.err) return { state: null, error: gr.err };
  const gw = validateWrite(body[4] ?? '', 5);
  if (gw.err) return { state: null, error: gw.err };
  const gxChar = body[5] ?? '';
  if (!['x', '-', 's', 'S'].includes(gxChar)) {
    return {
      state: null,
      error: `Invalid character '${gxChar}' at position 6: expected 'x', '-', 's', or 'S'.`,
    };
  }

  const or = validateRead(body[6] ?? '', 7);
  if (or.err) return { state: null, error: or.err };
  const ow = validateWrite(body[7] ?? '', 8);
  if (ow.err) return { state: null, error: ow.err };
  const oxChar = body[8] ?? '';
  if (!['x', '-', 't', 'T'].includes(oxChar)) {
    return {
      state: null,
      error: `Invalid character '${oxChar}' at position 9: expected 'x', '-', 't', or 'T'.`,
    };
  }

  return {
    state: {
      owner: {
        read: ur.val,
        write: uw.val,
        execute: uxChar === 'x' || uxChar === 's',
      },
      group: {
        read: gr.val,
        write: gw.val,
        execute: gxChar === 'x' || gxChar === 's',
      },
      other: {
        read: or.val,
        write: ow.val,
        execute: oxChar === 'x' || oxChar === 't',
      },
      special: {
        setuid: uxChar === 's' || uxChar === 'S',
        setgid: gxChar === 's' || gxChar === 'S',
        sticky: oxChar === 't' || oxChar === 'T',
      },
    },
    error: null,
  };
}

function quoteShellPath(rawPath: string): string {
  const trimmed = rawPath.trim() || 'filename';
  if (/^[A-Za-z0-9_./~-]+$/.test(trimmed)) return trimmed;
  return `'${trimmed.replace(/'/g, `'\\''`)}'`;
}

export function buildChmodShellCommand(
  state: ChmodState,
  targetPath: string,
  recursive: boolean,
): string {
  const { compactOctal } = chmodStateToOctal(state);
  const flag = recursive ? '-R ' : '';
  return `chmod ${flag}${compactOctal} ${quoteShellPath(targetPath)}`;
}

export function getChmodSecurityWarning(state: ChmodState): string | null {
  if (state.other.write && !state.special.sticky) {
    return 'World-writable without sticky bit: any local user can modify or replace this file/directory.';
  }
  if (state.special.setuid && (state.group.write || state.other.write)) {
    return 'Critical risk: setuid combined with group/world write permissions allows privilege escalation.';
  }
  return null;
}
