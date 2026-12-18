/**
 * systemd unit files: a form model for .service, .timer, .socket and .path units, a lossless
 * parser (comments, blank lines and keys the form does not know are kept) and a renderer that only
 * touches the keys the user actually changed.
 */
import { isValidTimespan, validateOnCalendar } from './calendar';

export { validateOnCalendar, nextRuns, isValidTimespan } from './calendar';
export type { CalendarResult, CalendarSpec } from './calendar';

export type UnitType = 'service' | 'timer' | 'socket' | 'path';
export const UNIT_TYPES: readonly UnitType[] = ['service', 'timer', 'socket', 'path'];

export const MAX_UNIT_TEXT = 100_000;

// ── Document model ───────────────────────────────────────────────────────────

export type Entry =
  | { kind: 'kv'; key: string; value: string }
  | { kind: 'comment' | 'blank' | 'raw'; text: string };

export interface Section {
  /** '' for lines before the first section header. */
  name: string;
  entries: Entry[];
}

export type UnitDocument = Section[];

/** Reads unit-file text into sections. Never throws; odd lines are kept as `raw`. */
export function parseDocument(text: string): UnitDocument {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const doc: UnitDocument = [{ name: '', entries: [] }];
  let current = doc[0] as Section;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (trimmed === '') {
      current.entries.push({ kind: 'blank', text: '' });
      continue;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
      current.entries.push({ kind: 'comment', text: line });
      continue;
    }
    const header = /^\[([^\]]+)\]\s*$/.exec(trimmed);
    if (header) {
      current = { name: header[1] ?? '', entries: [] };
      doc.push(current);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0 && /^[A-Za-z][A-Za-z0-9]*$/.test(line.slice(0, eq).trim())) {
      let value = line.slice(eq + 1).replace(/^\s+/, '');
      // A trailing backslash continues the value on the next line; keep it verbatim.
      while (/\\$/.test(value) && i + 1 < lines.length) {
        i += 1;
        value += `\n${lines[i] ?? ''}`;
      }
      current.entries.push({ kind: 'kv', key: line.slice(0, eq).trim(), value });
      continue;
    }
    current.entries.push({ kind: 'raw', text: line });
  }
  // Drop the empty leading section when nothing precedes the first header.
  if (doc[0]?.entries.length === 0 && doc.length > 1) doc.shift();
  return doc;
}

export function renderDocument(doc: UnitDocument): string {
  const out: string[] = [];
  for (const section of doc) {
    if (section.name !== '') out.push(`[${section.name}]`);
    for (const e of section.entries) {
      if (e.kind === 'kv') out.push(`${e.key}=${e.value}`);
      else out.push(e.text);
    }
  }
  // No blank line at the very end, one newline after the last line.
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.length === 0 ? '' : `${out.join('\n')}\n`;
}

// ── Fields ───────────────────────────────────────────────────────────────────

/**
 * - `text`: one value (last one wins in systemd)
 * - `list`: space-separated values
 * - `lines`: one entry per line (Exec*, Environment)
 * - `flag`: off (empty) or on (`yes`)
 * - `choice`: off (empty) or one of `choices`
 */
export type FieldKind = 'text' | 'list' | 'lines' | 'flag' | 'choice';

export interface FieldDef {
  section: string;
  key: string;
  kind: FieldKind;
  choices?: readonly string[];
}

export const fieldId = (f: Pick<FieldDef, 'section' | 'key'>) => `${f.section}.${f.key}`;

export interface HardeningOption {
  key: string;
  kind: 'flag' | 'choice';
  choices?: readonly string[];
  /** Value used by presets (choice options). */
  value: string;
  label: string;
  explain: string;
  /** What could break when this is on. */
  caution?: string;
}

export const HARDENING_OPTIONS: readonly HardeningOption[] = [
  {
    key: 'NoNewPrivileges',
    kind: 'flag',
    value: 'yes',
    label: 'No new privileges',
    explain: 'The service and its children can never gain more privileges (blocks setuid tricks).',
    caution: 'Breaks services that call sudo or setuid helpers.',
  },
  {
    key: 'PrivateTmp',
    kind: 'flag',
    value: 'yes',
    label: 'Private /tmp',
    explain: 'Gives the service its own /tmp and /var/tmp, invisible to other processes.',
  },
  {
    key: 'ProtectSystem',
    kind: 'choice',
    choices: ['full', 'strict'],
    value: 'full',
    label: 'Protect system',
    explain: '"full" makes /usr, /boot and /etc read-only; "strict" makes the whole file system read-only except /dev, /proc, /sys and ReadWritePaths.',
    caution: 'With "strict" list every directory the service writes to under Read-write paths.',
  },
  {
    key: 'ProtectHome',
    kind: 'choice',
    choices: ['read-only', 'tmpfs', 'yes'],
    value: 'yes',
    label: 'Protect home',
    explain: '"yes" hides /home, /root and /run/user; "read-only" shows them read-only; "tmpfs" shows empty ones.',
    caution: 'Breaks services that must read or write inside a home directory.',
  },
  {
    key: 'PrivateDevices',
    kind: 'flag',
    value: 'yes',
    label: 'Private devices',
    explain: 'Hides physical devices; only /dev/null, /dev/zero, /dev/random and friends remain.',
    caution: 'Breaks services that use a GPU, serial port or other hardware.',
  },
  {
    key: 'ProtectKernelTunables',
    kind: 'flag',
    value: 'yes',
    label: 'Protect kernel tunables',
    explain: 'Makes /proc/sys, /sys and similar kernel settings read-only.',
  },
  {
    key: 'ProtectKernelModules',
    kind: 'flag',
    value: 'yes',
    label: 'Protect kernel modules',
    explain: 'Forbids loading or unloading kernel modules.',
  },
  {
    key: 'ProtectKernelLogs',
    kind: 'flag',
    value: 'yes',
    label: 'Protect kernel logs',
    explain: 'Blocks access to the kernel log ring buffer (dmesg).',
  },
  {
    key: 'ProtectControlGroups',
    kind: 'flag',
    value: 'yes',
    label: 'Protect control groups',
    explain: 'Makes the cgroup file system read-only.',
  },
  {
    key: 'ProtectClock',
    kind: 'flag',
    value: 'yes',
    label: 'Protect clock',
    explain: 'Forbids changing the system clock.',
  },
  {
    key: 'ProtectHostname',
    kind: 'flag',
    value: 'yes',
    label: 'Protect hostname',
    explain: 'Forbids changing the hostname.',
  },
  {
    key: 'RestrictSUIDSGID',
    kind: 'flag',
    value: 'yes',
    label: 'Restrict setuid/setgid',
    explain: 'Stops the service from creating files with the setuid or setgid bit.',
  },
  {
    key: 'RestrictRealtime',
    kind: 'flag',
    value: 'yes',
    label: 'Restrict realtime',
    explain: 'Forbids realtime scheduling, which could starve the machine.',
  },
  {
    key: 'RestrictNamespaces',
    kind: 'flag',
    value: 'yes',
    label: 'Restrict namespaces',
    explain: 'Forbids creating new namespaces (containers, user namespaces).',
    caution: 'Breaks services that run containers or browsers with their own sandbox.',
  },
  {
    key: 'LockPersonality',
    kind: 'flag',
    value: 'yes',
    label: 'Lock personality',
    explain: 'Locks the execution domain so the process cannot switch to a legacy personality.',
  },
  {
    key: 'MemoryDenyWriteExecute',
    kind: 'flag',
    value: 'yes',
    label: 'Deny writable+executable memory',
    explain: 'Blocks memory that is both writable and executable, which stops many exploits.',
    caution: 'Breaks anything with a JIT compiler: Node.js, Java, .NET, PHP with JIT, Python with numba.',
  },
  {
    key: 'SystemCallArchitectures',
    kind: 'choice',
    choices: ['native'],
    value: 'native',
    label: 'Native system calls only',
    explain: 'Only allows system calls of the machine\u2019s own architecture (no 32-bit tricks on 64-bit).',
  },
  {
    key: 'ProtectProc',
    kind: 'choice',
    choices: ['invisible', 'noaccess', 'ptraceable'],
    value: 'invisible',
    label: 'Hide other processes',
    explain: '"invisible" hides other users\u2019 processes in /proc.',
  },
  {
    key: 'UMask',
    kind: 'choice',
    choices: ['0077', '0027', '0022'],
    value: '0077',
    label: 'Restrictive file mode mask',
    explain: '0077 makes new files private to the service user.',
  },
];

export type HardeningPresetId = 'none' | 'basic' | 'strict' | 'maximum';

const BASIC = ['NoNewPrivileges', 'PrivateTmp', 'ProtectSystem', 'RestrictSUIDSGID'];
const STRICT = [
  ...BASIC,
  'ProtectHome',
  'PrivateDevices',
  'ProtectKernelTunables',
  'ProtectKernelModules',
  'ProtectKernelLogs',
  'ProtectControlGroups',
  'RestrictRealtime',
  'LockPersonality',
];
const MAXIMUM = [
  ...STRICT,
  'ProtectClock',
  'ProtectHostname',
  'RestrictNamespaces',
  'MemoryDenyWriteExecute',
  'SystemCallArchitectures',
  'ProtectProc',
  'UMask',
];

export const HARDENING_PRESETS: Record<
  HardeningPresetId,
  { label: string; explain: string; keys: readonly string[]; values?: Record<string, string> }
> = {
  none: { label: 'None', explain: 'No hardening options.', keys: [] },
  basic: {
    label: 'Basic',
    explain: 'Safe for most services: no new privileges, private /tmp, read-only /usr and /etc.',
    keys: BASIC,
  },
  strict: {
    label: 'Strict',
    explain: 'Basic plus hidden home directories, no devices and a read-only kernel interface.',
    keys: STRICT,
  },
  maximum: {
    label: 'Maximum',
    explain: 'Everything above with ProtectSystem=strict. Test it: it breaks JIT runtimes and anything that writes outside ReadWritePaths.',
    keys: MAXIMUM,
    values: { ProtectSystem: 'strict' },
  },
};

export const HARDENING_KEYS = new Set(HARDENING_OPTIONS.map((o) => o.key));

export function hardeningValues(preset: HardeningPresetId): Record<string, string> {
  const p = HARDENING_PRESETS[preset];
  const out: Record<string, string> = {};
  for (const opt of HARDENING_OPTIONS) {
    out[opt.key] = p.keys.includes(opt.key) ? (p.values?.[opt.key] ?? opt.value) : '';
  }
  return out;
}

function hardeningFields(): FieldDef[] {
  return HARDENING_OPTIONS.map((o) => ({
    section: 'Service',
    key: o.key,
    kind: o.kind,
    ...(o.choices ? { choices: o.choices } : {}),
  }));
}

const UNIT_FIELDS: FieldDef[] = [
  { section: 'Unit', key: 'Description', kind: 'text' },
  { section: 'Unit', key: 'Documentation', kind: 'list' },
  { section: 'Unit', key: 'After', kind: 'list' },
  { section: 'Unit', key: 'Wants', kind: 'list' },
  { section: 'Unit', key: 'Requires', kind: 'list' },
];

const SERVICE_FIELDS: FieldDef[] = [
  {
    section: 'Service',
    key: 'Type',
    kind: 'choice',
    choices: ['simple', 'exec', 'forking', 'oneshot', 'notify', 'idle'],
  },
  { section: 'Service', key: 'ExecStartPre', kind: 'lines' },
  { section: 'Service', key: 'ExecStart', kind: 'lines' },
  { section: 'Service', key: 'ExecReload', kind: 'lines' },
  { section: 'Service', key: 'ExecStop', kind: 'lines' },
  { section: 'Service', key: 'WorkingDirectory', kind: 'text' },
  { section: 'Service', key: 'User', kind: 'text' },
  { section: 'Service', key: 'Group', kind: 'text' },
  { section: 'Service', key: 'Environment', kind: 'lines' },
  { section: 'Service', key: 'EnvironmentFile', kind: 'lines' },
  {
    section: 'Service',
    key: 'Restart',
    kind: 'choice',
    choices: ['no', 'on-failure', 'always', 'on-abnormal', 'on-success'],
  },
  { section: 'Service', key: 'RestartSec', kind: 'text' },
  ...hardeningFields(),
  { section: 'Service', key: 'ReadWritePaths', kind: 'list' },
  { section: 'Service', key: 'ReadOnlyPaths', kind: 'list' },
];

const TIMER_FIELDS: FieldDef[] = [
  { section: 'Timer', key: 'OnCalendar', kind: 'lines' },
  { section: 'Timer', key: 'OnBootSec', kind: 'text' },
  { section: 'Timer', key: 'OnStartupSec', kind: 'text' },
  { section: 'Timer', key: 'OnUnitActiveSec', kind: 'text' },
  { section: 'Timer', key: 'RandomizedDelaySec', kind: 'text' },
  { section: 'Timer', key: 'AccuracySec', kind: 'text' },
  { section: 'Timer', key: 'Persistent', kind: 'flag' },
  { section: 'Timer', key: 'Unit', kind: 'text' },
];

const SOCKET_FIELDS: FieldDef[] = [
  { section: 'Socket', key: 'ListenStream', kind: 'lines' },
  { section: 'Socket', key: 'ListenDatagram', kind: 'lines' },
  { section: 'Socket', key: 'Accept', kind: 'flag' },
  { section: 'Socket', key: 'SocketMode', kind: 'text' },
  { section: 'Socket', key: 'SocketUser', kind: 'text' },
  { section: 'Socket', key: 'SocketGroup', kind: 'text' },
  { section: 'Socket', key: 'Service', kind: 'text' },
];

const PATH_FIELDS: FieldDef[] = [
  { section: 'Path', key: 'PathExists', kind: 'lines' },
  { section: 'Path', key: 'PathExistsGlob', kind: 'lines' },
  { section: 'Path', key: 'PathChanged', kind: 'lines' },
  { section: 'Path', key: 'PathModified', kind: 'lines' },
  { section: 'Path', key: 'DirectoryNotEmpty', kind: 'lines' },
  { section: 'Path', key: 'MakeDirectory', kind: 'flag' },
  { section: 'Path', key: 'Unit', kind: 'text' },
];

const INSTALL_FIELDS: FieldDef[] = [{ section: 'Install', key: 'WantedBy', kind: 'list' }];

const BODY: Record<UnitType, FieldDef[]> = {
  service: SERVICE_FIELDS,
  timer: TIMER_FIELDS,
  socket: SOCKET_FIELDS,
  path: PATH_FIELDS,
};

const BODY_SECTION: Record<UnitType, string> = {
  service: 'Service',
  timer: 'Timer',
  socket: 'Socket',
  path: 'Path',
};

export function fieldsFor(type: UnitType): FieldDef[] {
  return [...UNIT_FIELDS, ...BODY[type], ...INSTALL_FIELDS];
}

// ── State ────────────────────────────────────────────────────────────────────

export type FieldValues = Record<string, string>;

export interface UnitState {
  type: UnitType;
  /** Unit name without the suffix, used for the file name and the commands. */
  name: string;
  values: FieldValues;
}

/** What the editor keeps from a pasted unit, so untouched lines come back byte for byte. */
export interface UnitBase {
  doc: UnitDocument;
  baseline: FieldValues;
}

const DEFAULT_WANTED_BY: Record<UnitType, string> = {
  service: 'multi-user.target',
  timer: 'timers.target',
  socket: 'sockets.target',
  path: 'multi-user.target',
};

export function defaultState(type: UnitType, name = 'myapp'): UnitState {
  const values: FieldValues = {};
  for (const f of fieldsFor(type)) values[fieldId(f)] = '';
  values['Install.WantedBy'] = DEFAULT_WANTED_BY[type];
  if (type === 'service') {
    values['Unit.Description'] = 'My application';
    values['Unit.After'] = 'network.target';
    values['Service.Type'] = 'simple';
    values['Service.ExecStart'] = '/usr/local/bin/myapp --serve';
    values['Service.Restart'] = 'on-failure';
    values['Service.RestartSec'] = '5s';
  } else if (type === 'timer') {
    values['Unit.Description'] = 'Run myapp on a schedule';
    values['Timer.OnCalendar'] = 'daily';
    values['Timer.Persistent'] = 'yes';
  } else if (type === 'socket') {
    values['Unit.Description'] = 'myapp socket';
    values['Socket.ListenStream'] = '127.0.0.1:8080';
  } else {
    values['Unit.Description'] = 'Watch a path for myapp';
    values['Path.PathChanged'] = '/var/spool/myapp';
  }
  return { type, name, values };
}

export function unitFileName(state: Pick<UnitState, 'type' | 'name'>): string {
  return `${state.name || 'myapp'}.${state.type}`;
}

const NAME_RE = /^[A-Za-z0-9:_.\\@-]{1,200}$/;
export function isValidUnitName(name: string): boolean {
  return NAME_RE.test(name) && !name.startsWith('.');
}

// ── Reading and writing values ───────────────────────────────────────────────

const YES = new Set(['yes', 'true', '1', 'on']);

function readField(section: Section | undefined, def: FieldDef): string {
  if (!section) return '';
  const entries = section.entries.filter(
    (e): e is Extract<Entry, { kind: 'kv' }> => e.kind === 'kv' && e.key === def.key,
  );
  if (entries.length === 0) return '';
  switch (def.kind) {
    case 'lines':
      return entries.map((e) => e.value).join('\n');
    case 'list':
      return entries.map((e) => e.value.trim()).filter(Boolean).join(' ');
    case 'text':
      return (entries[entries.length - 1]?.value ?? '').trim();
    case 'flag': {
      const v = (entries[entries.length - 1]?.value ?? '').trim().toLowerCase();
      return YES.has(v) ? 'yes' : '';
    }
    case 'choice': {
      const v = (entries[entries.length - 1]?.value ?? '').trim();
      return def.choices?.includes(v) ? v : '';
    }
  }
}

function desiredEntries(def: FieldDef, value: string): string[] {
  const v = value.replace(/\r\n?/g, '\n');
  switch (def.kind) {
    case 'lines':
      return v
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
    case 'list':
    case 'text': {
      const t = v.replace(/\s+/g, def.kind === 'list' ? ' ' : ' ').trim();
      return t === '' ? [] : [t];
    }
    case 'flag':
      return v.trim() === '' ? [] : ['yes'];
    case 'choice':
      return v.trim() === '' ? [] : [v.trim()];
  }
}

/** Sections in the order systemd documents them. */
function sectionOrder(type: UnitType): string[] {
  return ['Unit', BODY_SECTION[type], 'Install'];
}

function applyField(doc: UnitDocument, def: FieldDef, value: string, type: UnitType): void {
  const wanted = desiredEntries(def, value);
  let section = doc.find((s) => s.name === def.section);
  if (!section) {
    if (wanted.length === 0) return;
    section = { name: def.section, entries: [] };
    const order = sectionOrder(type);
    const rank = (n: string) => {
      const i = order.indexOf(n);
      return i === -1 ? order.length : i;
    };
    let at = doc.length;
    for (let i = 0; i < doc.length; i++) {
      const s = doc[i] as Section;
      if (s.name !== '' && rank(s.name) > rank(def.section)) {
        at = i;
        break;
      }
    }
    // Keep a blank line between sections.
    const prev = doc[at - 1];
    if (prev && prev.entries.length > 0 && prev.entries[prev.entries.length - 1]?.kind !== 'blank') {
      prev.entries.push({ kind: 'blank', text: '' });
    }
    doc.splice(at, 0, section);
    if (at < doc.length - 1) section.entries.push({ kind: 'blank', text: '' });
  }

  const idx: number[] = [];
  section.entries.forEach((e, i) => {
    if (e.kind === 'kv' && e.key === def.key) idx.push(i);
  });
  const fresh: Entry[] = wanted.map((v) => ({ kind: 'kv', key: def.key, value: v }));
  if (idx.length === 0) {
    if (fresh.length === 0) return;
    // Insert before trailing blank lines so the section stays tidy.
    let at = section.entries.length;
    while (at > 0 && section.entries[at - 1]?.kind === 'blank') at -= 1;
    section.entries.splice(at, 0, ...fresh);
    return;
  }
  const first = idx[0] as number;
  for (let k = idx.length - 1; k >= 0; k--) section.entries.splice(idx[k] as number, 1);
  section.entries.splice(first, 0, ...fresh);
}

/** Builds the unit text from the form, on top of a pasted unit when there is one. */
export function renderUnit(state: UnitState, base?: UnitBase | null): string {
  const doc: UnitDocument = base
    ? base.doc.map((s) => ({ name: s.name, entries: s.entries.map((e) => ({ ...e })) }))
    : [];
  for (const def of fieldsFor(state.type)) {
    const id = fieldId(def);
    const value = state.values[id] ?? '';
    if (base && (base.baseline[id] ?? '') === value) continue; // untouched: keep the pasted lines
    applyField(doc, def, value, state.type);
  }
  return renderDocument(doc);
}

export type ParseUnitResult =
  | { ok: true; state: UnitState; base: UnitBase; unknownKeys: string[]; rawLines: number }
  | { ok: false; error: string };

/** Fills the form from pasted unit text. Keys the form does not manage stay in the base. */
export function parseUnit(text: string, name = 'myapp'): ParseUnitResult {
  if (text.trim() === '') return { ok: false, error: 'Paste a unit file first.' };
  if (text.length > MAX_UNIT_TEXT) {
    return { ok: false, error: 'That text is too long to be a unit file.' };
  }
  const doc = parseDocument(text);
  const type = UNIT_TYPES.find((t) => doc.some((s) => s.name === BODY_SECTION[t]));
  if (!type) {
    return {
      ok: false,
      error: 'No [Service], [Timer], [Socket] or [Path] section found. Other unit kinds are not supported.',
    };
  }
  const values: FieldValues = {};
  const known = new Set<string>();
  for (const def of fieldsFor(type)) {
    const id = fieldId(def);
    values[id] = readField(doc.find((s) => s.name === def.section), def);
    known.add(id);
  }
  const unknownKeys: string[] = [];
  let rawLines = 0;
  for (const s of doc) {
    for (const e of s.entries) {
      if (e.kind === 'raw') rawLines += 1;
      if (e.kind === 'kv' && !known.has(`${s.name}.${e.key}`)) unknownKeys.push(`${s.name}.${e.key}`);
    }
  }
  return {
    ok: true,
    state: { type, name: isValidUnitName(name) ? name : 'myapp', values },
    base: { doc, baseline: { ...values } },
    unknownKeys,
    rawLines,
  };
}

// ── Checks ───────────────────────────────────────────────────────────────────

export interface Issue {
  level: 'error' | 'warning';
  field?: string;
  message: string;
}

const EXEC_PREFIX = /^[@\-:+!]+/;

export function validateState(state: UnitState): Issue[] {
  const v = (id: string) => (state.values[id] ?? '').trim();
  const issues: Issue[] = [];
  if (!isValidUnitName(state.name)) {
    issues.push({
      level: 'error',
      field: 'name',
      message: 'Unit names use letters, digits and : _ . @ - only, and cannot start with a dot.',
    });
  }
  if (v('Unit.Description') === '') {
    issues.push({ level: 'warning', field: 'Unit.Description', message: 'A short Description shows up in systemctl status.' });
  }

  if (state.type === 'service') {
    const execs = desiredEntries({ section: 'Service', key: 'ExecStart', kind: 'lines' }, state.values['Service.ExecStart'] ?? '');
    if (execs.length === 0) {
      issues.push({ level: 'error', field: 'Service.ExecStart', message: 'A service needs ExecStart (the command to run).' });
    }
    for (const line of execs) {
      const cmd = line.replace(EXEC_PREFIX, '').trim();
      if (!cmd.startsWith('/')) {
        issues.push({
          level: 'error',
          field: 'Service.ExecStart',
          message: `ExecStart must start with an absolute path (like /usr/bin/app), not "${cmd.split(/\s+/)[0] ?? ''}".`,
        });
      }
    }
    if (execs.length > 1 && v('Service.Type') !== 'oneshot') {
      issues.push({ level: 'error', field: 'Service.ExecStart', message: 'Several ExecStart lines are only allowed when Type is oneshot.' });
    }
    const rs = v('Service.RestartSec');
    if (rs !== '' && !isValidTimespan(rs)) {
      issues.push({ level: 'error', field: 'Service.RestartSec', message: `"${rs}" is not a time span. Try 5s or 1min.` });
    }
    const wd = v('Service.WorkingDirectory');
    if (wd !== '' && !wd.startsWith('/') && wd !== '~' && !wd.startsWith('-/')) {
      issues.push({ level: 'error', field: 'Service.WorkingDirectory', message: 'WorkingDirectory must be an absolute path (or ~).' });
    }
    if (v('Service.ProtectSystem') === 'strict' && v('Service.ReadWritePaths') === '') {
      issues.push({ level: 'warning', field: 'Service.ReadWritePaths', message: 'ProtectSystem=strict makes everything read-only. List the paths the service writes to.' });
    }
  }

  if (state.type === 'timer') {
    const cal = (state.values['Timer.OnCalendar'] ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const c of cal) {
      const r = validateOnCalendar(c);
      if (!r.ok) issues.push({ level: 'error', field: 'Timer.OnCalendar', message: `${c}: ${r.error}` });
    }
    const monotonic = ['OnBootSec', 'OnStartupSec', 'OnUnitActiveSec'];
    for (const k of monotonic) {
      const t = v(`Timer.${k}`);
      if (t !== '' && !isValidTimespan(t)) {
        issues.push({ level: 'error', field: `Timer.${k}`, message: `"${t}" is not a time span. Try 5min or 1h 30min.` });
      }
    }
    for (const k of ['RandomizedDelaySec', 'AccuracySec']) {
      const t = v(`Timer.${k}`);
      if (t !== '' && !isValidTimespan(t)) {
        issues.push({ level: 'error', field: `Timer.${k}`, message: `"${t}" is not a time span.` });
      }
    }
    if (cal.length === 0 && monotonic.every((k) => v(`Timer.${k}`) === '')) {
      issues.push({ level: 'error', field: 'Timer.OnCalendar', message: 'A timer needs OnCalendar, OnBootSec, OnStartupSec or OnUnitActiveSec.' });
    }
    if (v('Timer.Persistent') !== '' && cal.length === 0) {
      issues.push({ level: 'warning', field: 'Timer.Persistent', message: 'Persistent only matters for OnCalendar schedules.' });
    }
  }

  if (state.type === 'socket') {
    const listens = ['ListenStream', 'ListenDatagram'].flatMap((k) =>
      desiredEntries({ section: 'Socket', key: k, kind: 'lines' }, state.values[`Socket.${k}`] ?? ''),
    );
    if (listens.length === 0) {
      issues.push({ level: 'error', field: 'Socket.ListenStream', message: 'A socket needs ListenStream or ListenDatagram.' });
    }
    for (const l of listens) {
      if (!/^(?:\/|@|\[[0-9a-fA-F:.]+\]:\d+$|[\w.-]+:\d+$|\d+$|\*:\d+$)/.test(l)) {
        issues.push({ level: 'error', field: 'Socket.ListenStream', message: `"${l}" is not an address I recognise. Use a port (8080), host:port or an absolute socket path.` });
      }
    }
    const mode = v('Socket.SocketMode');
    if (mode !== '' && !/^0?[0-7]{3,4}$/.test(mode)) {
      issues.push({ level: 'error', field: 'Socket.SocketMode', message: 'SocketMode is an octal mode such as 0660.' });
    }
  }

  if (state.type === 'path') {
    const keys = ['PathExists', 'PathExistsGlob', 'PathChanged', 'PathModified', 'DirectoryNotEmpty'];
    const all = keys.flatMap((k) => desiredEntries({ section: 'Path', key: k, kind: 'lines' }, state.values[`Path.${k}`] ?? ''));
    if (all.length === 0) {
      issues.push({ level: 'error', field: 'Path.PathChanged', message: 'A path unit needs at least one of PathExists, PathChanged, PathModified, DirectoryNotEmpty or PathExistsGlob.' });
    }
    for (const p of all) {
      if (!p.startsWith('/')) {
        issues.push({ level: 'error', field: 'Path.PathChanged', message: `"${p}" must be an absolute path.` });
      }
    }
  }
  return issues;
}

// ── Install commands ─────────────────────────────────────────────────────────

/** The shell commands to put the unit in place and start it. */
export function installCommands(state: Pick<UnitState, 'type' | 'name' | 'values'>): string {
  const file = unitFileName(state);
  const lines = [
    `# Save the unit above as ${file}, then:`,
    `sudo install -m 0644 ${file} /etc/systemd/system/${file}`,
    `systemd-analyze verify /etc/systemd/system/${file}`,
    'sudo systemctl daemon-reload',
    `sudo systemctl enable --now ${file}`,
    '',
    `systemctl status ${file}`,
  ];
  if (state.type === 'service') lines.push(`journalctl -u ${file} -f`);
  if (state.type === 'timer') {
    lines.push(`systemctl list-timers ${file}`);
    const target = (state.values['Timer.Unit'] ?? '').trim() || `${state.name || 'myapp'}.service`;
    lines.push(`# A timer starts ${target}: create that unit too.`);
  }
  if (state.type === 'socket') {
    const target = (state.values['Socket.Service'] ?? '').trim() || `${state.name || 'myapp'}.service`;
    lines.push(`# A socket starts ${target} on the first connection: create that unit too.`);
  }
  if (state.type === 'path') {
    const target = (state.values['Path.Unit'] ?? '').trim() || `${state.name || 'myapp'}.service`;
    lines.push(`# A path unit starts ${target} when the path changes: create that unit too.`);
  }
  return lines.join('\n');
}

// ── Schedule presets ─────────────────────────────────────────────────────────

export interface SchedulePreset {
  id: string;
  label: string;
  set: Partial<Record<'OnCalendar' | 'OnBootSec' | 'OnUnitActiveSec' | 'Persistent', string>>;
}

export const SCHEDULE_PRESETS: readonly SchedulePreset[] = [
  { id: 'minutely', label: 'Every minute', set: { OnCalendar: 'minutely', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'every15', label: 'Every 15 minutes', set: { OnCalendar: '*:0/15', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'hourly', label: 'Hourly', set: { OnCalendar: 'hourly', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'every6h', label: 'Every 6 hours', set: { OnCalendar: '00/6:00:00', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'daily', label: 'Daily at 02:30', set: { OnCalendar: '*-*-* 02:30:00', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'weekdays', label: 'Weekdays at 09:00', set: { OnCalendar: 'Mon..Fri *-*-* 09:00:00', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'weekly', label: 'Weekly, Sunday 03:00', set: { OnCalendar: 'Sun *-*-* 03:00:00', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'monthly', label: 'Monthly, 1st at 04:00', set: { OnCalendar: '*-*-01 04:00:00', OnBootSec: '', OnUnitActiveSec: '' } },
  { id: 'boot', label: '5 min after boot, then hourly', set: { OnCalendar: '', OnBootSec: '5min', OnUnitActiveSec: '1h' } },
];
