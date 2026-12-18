import { describe, expect, it } from 'vitest';
import {
  HARDENING_OPTIONS,
  HARDENING_PRESETS,
  SCHEDULE_PRESETS,
  defaultState,
  hardeningValues,
  installCommands,
  isValidTimespan,
  isValidUnitName,
  nextRuns,
  parseDocument,
  parseUnit,
  renderDocument,
  renderUnit,
  unitFileName,
  validateOnCalendar,
  validateState,
  type UnitState,
} from './logic';

const SSH_SERVICE = `[Unit]
Description=OpenBSD Secure Shell server
Documentation=man:sshd(8) man:sshd_config(5)
After=network.target auditd.service
ConditionPathExists=!/etc/ssh/sshd_not_to_be_run

[Service]
EnvironmentFile=-/etc/default/ssh
# check the config first
ExecStartPre=/usr/sbin/sshd -t
ExecStart=/usr/sbin/sshd -D $SSHD_OPTS
ExecReload=/usr/sbin/sshd -t
ExecReload=/bin/kill -HUP $MAINPID
KillMode=process
Restart=on-failure
RestartPreventExitStatus=255
Type=notify
RuntimeDirectory=sshd
RuntimeDirectoryMode=0755

[Install]
WantedBy=multi-user.target
Alias=sshd.service
`;

function keys(text: string): string[] {
  return parseDocument(text).flatMap((s) =>
    s.entries.filter((e) => e.kind === 'kv').map((e) => `${s.name}.${(e as { key: string }).key}`),
  );
}

describe('document parser and renderer', () => {
  it('round-trips a real unit byte for byte', () => {
    expect(renderDocument(parseDocument(SSH_SERVICE))).toBe(SSH_SERVICE);
  });

  it('keeps comments, blank lines, continuation lines and odd lines', () => {
    const text = `# top comment\n[Service]\n; semicolon\nExecStart=/bin/a \\\n  --b \\\n  --c\nnot a pair\n\n[Install]\nWantedBy=multi-user.target\n`;
    const doc = parseDocument(text);
    expect(renderDocument(doc)).toBe(text);
    const svc = doc.find((s) => s.name === 'Service');
    expect(svc?.entries.some((e) => e.kind === 'raw' && e.text === 'not a pair')).toBe(true);
    expect(svc?.entries.some((e) => e.kind === 'kv' && e.value.includes('--c'))).toBe(true);
  });

  it('normalises line endings and the final newline', () => {
    expect(renderDocument(parseDocument('[Unit]\r\nDescription=x'))).toBe('[Unit]\nDescription=x\n');
    expect(renderDocument(parseDocument(''))).toBe('');
    expect(renderDocument(parseDocument('\n\n'))).toBe('');
  });
});

describe('render from the form', () => {
  it('renders a service with sections in order', () => {
    const state = defaultState('service', 'api');
    const out = renderUnit(state);
    expect(out).toBe(`[Unit]
Description=My application
After=network.target

[Service]
Type=simple
ExecStart=/usr/local/bin/myapp --serve
Restart=on-failure
RestartSec=5s

[Install]
WantedBy=multi-user.target
`);
    expect(unitFileName(state)).toBe('api.service');
  });

  it('renders a timer, a socket and a path unit', () => {
    expect(renderUnit(defaultState('timer'))).toContain('[Timer]\nOnCalendar=daily\nPersistent=yes');
    expect(renderUnit(defaultState('timer'))).toContain('WantedBy=timers.target');
    expect(renderUnit(defaultState('socket'))).toContain('[Socket]\nListenStream=127.0.0.1:8080');
    expect(renderUnit(defaultState('path'))).toContain('[Path]\nPathChanged=/var/spool/myapp');
  });

  it('writes one line per entry for multi-line fields and trims blank ones', () => {
    const s = defaultState('service');
    s.values['Service.Environment'] = 'A=1\n\n  B=two words  \n';
    s.values['Service.ExecStartPre'] = '/bin/true';
    const out = renderUnit(s);
    expect(out).toContain('Environment=A=1\nEnvironment=B=two words\n');
    expect(out.indexOf('ExecStartPre')).toBeLessThan(out.indexOf('ExecStart='));
  });

  it('adds hardening presets and keeps their order stable', () => {
    const s = defaultState('service');
    Object.entries(hardeningValues('basic')).forEach(([k, v]) => (s.values[`Service.${k}`] = v));
    const out = renderUnit(s);
    for (const k of ['NoNewPrivileges=yes', 'PrivateTmp=yes', 'ProtectSystem=full', 'RestrictSUIDSGID=yes']) {
      expect(out).toContain(k);
    }
    expect(out).not.toContain('ProtectHome');
    const strict = hardeningValues('maximum');
    expect(strict.ProtectSystem).toBe('strict');
    expect(strict.MemoryDenyWriteExecute).toBe('yes');
    expect(hardeningValues('none').PrivateTmp).toBe('');
  });

  it('presets only contain known options and grow from basic to maximum', () => {
    const known = new Set(HARDENING_OPTIONS.map((o) => o.key));
    for (const p of Object.values(HARDENING_PRESETS)) for (const k of p.keys) expect(known.has(k)).toBe(true);
    expect(HARDENING_PRESETS.basic.keys.length).toBeLessThan(HARDENING_PRESETS.strict.keys.length);
    expect(HARDENING_PRESETS.strict.keys.length).toBeLessThan(HARDENING_PRESETS.maximum.keys.length);
    for (const o of HARDENING_OPTIONS) expect(o.explain.length).toBeGreaterThan(10);
  });
});

describe('paste then edit', () => {
  it('returns the same text when nothing is changed', () => {
    const r = parseUnit(SSH_SERVICE);
    if (!r.ok) throw new Error(r.error);
    expect(renderUnit(r.state, r.base)).toBe(SSH_SERVICE);
  });

  it('fills the form and lists keys it does not manage', () => {
    const r = parseUnit(SSH_SERVICE, 'ssh');
    if (!r.ok) throw new Error(r.error);
    expect(r.state.type).toBe('service');
    expect(r.state.name).toBe('ssh');
    expect(r.state.values['Unit.Description']).toBe('OpenBSD Secure Shell server');
    expect(r.state.values['Service.ExecReload']).toBe('/usr/sbin/sshd -t\n/bin/kill -HUP $MAINPID');
    expect(r.state.values['Service.Type']).toBe('notify');
    expect(r.unknownKeys).toEqual(
      expect.arrayContaining(['Unit.ConditionPathExists', 'Service.KillMode', 'Service.RuntimeDirectory', 'Install.Alias']),
    );
  });

  it('keeps unknown keys and comments when a field changes', () => {
    const r = parseUnit(SSH_SERVICE);
    if (!r.ok) throw new Error(r.error);
    const state: UnitState = { ...r.state, values: { ...r.state.values, 'Service.RestartSec': '10s', 'Service.NoNewPrivileges': 'yes' } };
    const out = renderUnit(state, r.base);
    expect(out).toContain('KillMode=process');
    expect(out).toContain('RuntimeDirectoryMode=0755');
    expect(out).toContain('Alias=sshd.service');
    expect(out).toContain('# check the config first');
    expect(out).toContain('RestartSec=10s');
    expect(out).toContain('NoNewPrivileges=yes');
    // Everything else is unchanged and in the same order.
    expect(keys(out)).toEqual(expect.arrayContaining(keys(SSH_SERVICE)));
    expect(out.indexOf('ExecReload=/bin/kill')).toBeGreaterThan(out.indexOf('ExecReload=/usr/sbin/sshd -t'));
  });

  it('removes a key whose field is cleared, and replaces a value in place', () => {
    const r = parseUnit(SSH_SERVICE);
    if (!r.ok) throw new Error(r.error);
    const state: UnitState = {
      ...r.state,
      values: { ...r.state.values, 'Service.Restart': '', 'Unit.Description': 'Changed' },
    };
    const out = renderUnit(state, r.base);
    expect(out).not.toMatch(/^Restart=/m);
    expect(out).toContain('RestartPreventExitStatus=255');
    expect(out).toContain('[Unit]\nDescription=Changed\nDocumentation=');
  });

  it('keeps a hardening value the form does not know', () => {
    const r = parseUnit('[Service]\nExecStart=/bin/x\nProtectSystem=weird\nPrivateTmp=true\n');
    if (!r.ok) throw new Error(r.error);
    expect(r.state.values['Service.ProtectSystem']).toBe('');
    expect(r.state.values['Service.PrivateTmp']).toBe('yes');
    expect(renderUnit(r.state, r.base)).toContain('ProtectSystem=weird');
  });

  it('detects timer, socket and path units', () => {
    for (const [section, type] of [['Timer', 'timer'], ['Socket', 'socket'], ['Path', 'path']] as const) {
      const r = parseUnit(`[Unit]\nDescription=x\n\n[${section}]\n`);
      expect(r.ok && r.state.type).toBe(type);
    }
  });

  it('refuses empty text, other unit kinds and absurd sizes', () => {
    expect(parseUnit('')).toEqual({ ok: false, error: 'Paste a unit file first.' });
    expect(parseUnit('   \n')).toMatchObject({ ok: false });
    expect(parseUnit('[Mount]\nWhat=/dev/sda1\n')).toMatchObject({ ok: false });
    expect(parseUnit('just words')).toMatchObject({ ok: false });
    expect(parseUnit('x'.repeat(200_000))).toMatchObject({ ok: false });
  });

  it('survives binary-looking and malformed input', () => {
    expect(() => parseUnit('[Service\nExecStart\n=\n\u0000\u0001[Install]]')).not.toThrow();
    expect(parseUnit('[Service]\n=novalue\nKey with space=1\n')).toMatchObject({ ok: true, rawLines: 2 });
  });
});

describe('validation', () => {
  it('accepts the default of each type', () => {
    for (const t of ['service', 'timer', 'socket', 'path'] as const) {
      expect(validateState(defaultState(t)).filter((i) => i.level === 'error')).toEqual([]);
    }
  });

  it('flags a service without ExecStart or with a relative command', () => {
    const s = defaultState('service');
    s.values['Service.ExecStart'] = '';
    expect(validateState(s).some((i) => i.field === 'Service.ExecStart')).toBe(true);
    s.values['Service.ExecStart'] = 'myapp --x';
    expect(validateState(s)[0]?.message).toMatch(/absolute path/);
    s.values['Service.ExecStart'] = '-/usr/bin/ok --x';
    expect(validateState(s).filter((i) => i.level === 'error')).toEqual([]);
    s.values['Service.ExecStart'] = '/a\n/b';
    expect(validateState(s).some((i) => /oneshot/.test(i.message))).toBe(true);
    s.values['Service.Type'] = 'oneshot';
    expect(validateState(s).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('flags bad names, time spans and strict protection without write paths', () => {
    const s = defaultState('service');
    s.name = 'bad name';
    s.values['Service.RestartSec'] = 'soon';
    s.values['Service.ProtectSystem'] = 'strict';
    const issues = validateState(s);
    expect(issues.some((i) => i.field === 'name')).toBe(true);
    expect(issues.some((i) => i.field === 'Service.RestartSec')).toBe(true);
    expect(issues.some((i) => i.field === 'Service.ReadWritePaths' && i.level === 'warning')).toBe(true);
    expect(isValidUnitName('my-app@1.x')).toBe(true);
    expect(isValidUnitName('')).toBe(false);
    expect(isValidUnitName('.hidden')).toBe(false);
  });

  it('checks timers, sockets and paths', () => {
    const t = defaultState('timer');
    t.values['Timer.OnCalendar'] = 'every tuesday';
    expect(validateState(t).some((i) => i.field === 'Timer.OnCalendar')).toBe(true);
    t.values['Timer.OnCalendar'] = '';
    expect(validateState(t).some((i) => /needs OnCalendar/.test(i.message))).toBe(true);
    t.values['Timer.OnBootSec'] = '5min';
    expect(validateState(t).filter((i) => i.level === 'error')).toEqual([]);

    const sock = defaultState('socket');
    sock.values['Socket.ListenStream'] = 'not an address';
    expect(validateState(sock).some((i) => i.field === 'Socket.ListenStream')).toBe(true);
    sock.values['Socket.ListenStream'] = '/run/app.sock';
    sock.values['Socket.SocketMode'] = '999';
    expect(validateState(sock).some((i) => i.field === 'Socket.SocketMode')).toBe(true);

    const p = defaultState('path');
    p.values['Path.PathChanged'] = 'relative/dir';
    expect(validateState(p).some((i) => /absolute/.test(i.message))).toBe(true);
    p.values['Path.PathChanged'] = '';
    expect(validateState(p).some((i) => /at least one/.test(i.message))).toBe(true);
  });
});

describe('OnCalendar', () => {
  it.each([
    'minutely',
    'hourly',
    'daily',
    'weekly',
    'monthly',
    'quarterly',
    'semiannually',
    'yearly',
    'Mon..Fri *-*-* 09:00:00',
    'Mon,Wed,Fri 18:30',
    '*-*-* 02:30:00',
    '*-*-01 04:00:00',
    '*:0/15',
    '00/6:00:00',
    '2027-01-15 12:00',
    '12-25 00:00',
    '*-*-* 00:00:00 UTC',
    'Sat,Sun *-*-* 10:00 Europe/Berlin',
    '*-1,4,7,10-1 06:00',
    'DAILY',
    'Mon *-*-* *:00:00',
  ])('accepts %s', (expr) => {
    const r = validateOnCalendar(expr);
    expect(r.ok, expr).toBe(true);
  });

  it.each([
    '',
    '   ',
    'every tuesday',
    'tomorrow',
    '25:00',
    '12:61',
    '*-13-01',
    '*-*-32',
    'Funday *-*-* 10:00',
    'Fri..Mon',
    '*:*/0',
    '5..1 *-*-*',
    '10:00 11:00',
    '*-*~1',
    '*-*-* 10:00 Mars',
    '10:00:00:00',
    '1969-01-01',
    '--',
    '*-*-*-*',
    'x'.repeat(300),
  ])('rejects %j', (expr) => {
    const r = validateOnCalendar(expr);
    expect(r.ok, expr).toBe(false);
    if (!r.ok) expect(r.error.length).toBeGreaterThan(5);
  });

  it('computes the next runs for a local schedule', () => {
    const r = validateOnCalendar('*-*-* 02:30:00');
    if (!r.ok) throw new Error(r.error);
    const runs = nextRuns(r.spec, new Date(2027, 0, 10, 3, 0, 0), 3) ?? [];
    expect(runs.map((d) => [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()])).toEqual([
      [1, 11, 2, 30],
      [1, 12, 2, 30],
      [1, 13, 2, 30],
    ]);
  });

  it('handles weekdays, steps and UTC', () => {
    const wk = validateOnCalendar('Mon..Fri *-*-* 09:00:00');
    if (!wk.ok) throw new Error(wk.error);
    // 2027-01-08 is a Friday.
    const runs = nextRuns(wk.spec, new Date(2027, 0, 8, 10, 0, 0), 2) ?? [];
    expect(runs.map((d) => d.getDay())).toEqual([1, 2]); // Monday, Tuesday

    const step = validateOnCalendar('*:0/15');
    if (!step.ok) throw new Error(step.error);
    const s = nextRuns(step.spec, new Date(2027, 0, 1, 0, 1, 0), 3) ?? [];
    expect(s.map((d) => d.getMinutes())).toEqual([15, 30, 45]);

    const utc = validateOnCalendar('*-*-* 12:00:00 UTC');
    if (!utc.ok) throw new Error(utc.error);
    const u = nextRuns(utc.spec, new Date(Date.UTC(2027, 0, 1, 0, 0, 0)), 2) ?? [];
    expect(u.map((d) => d.toISOString())).toEqual(['2027-01-01T12:00:00.000Z', '2027-01-02T12:00:00.000Z']);
  });

  it('returns nothing for schedules that never fire and null for other zones', () => {
    const never = validateOnCalendar('*-02-30 10:00');
    if (!never.ok) throw new Error(never.error);
    expect(nextRuns(never.spec, new Date(2027, 0, 1))).toEqual([]);
    const berlin = validateOnCalendar('*-*-* 10:00 Europe/Berlin');
    if (!berlin.ok) throw new Error(berlin.error);
    expect(nextRuns(berlin.spec, new Date())).toBeNull();
  });

  it('every schedule preset is valid', () => {
    for (const p of SCHEDULE_PRESETS) {
      if (p.set.OnCalendar) expect(validateOnCalendar(p.set.OnCalendar).ok, p.id).toBe(true);
      if (p.set.OnBootSec) expect(isValidTimespan(p.set.OnBootSec), p.id).toBe(true);
      if (p.set.OnUnitActiveSec) expect(isValidTimespan(p.set.OnUnitActiveSec), p.id).toBe(true);
    }
  });
});

describe('time spans', () => {
  it.each(['5', '5s', '5min', '1h 30min', '1h30min', '2d', '1w', '90 s', '0.5s', 'infinity', '100ms', '1M'])('accepts %s', (t) => {
    expect(isValidTimespan(t)).toBe(true);
  });
  it.each(['', '  ', 'soon', 'min', '5 fortnights', '1h 30', '-5s', '5s,', '1..2s'])('rejects %j', (t) => {
    expect(isValidTimespan(t)).toBe(false);
  });
});

describe('install commands', () => {
  it('lists the commands for each type with the right file name', () => {
    const svc = installCommands(defaultState('service', 'api'));
    expect(svc).toContain('sudo install -m 0644 api.service /etc/systemd/system/api.service');
    expect(svc).toContain('sudo systemctl daemon-reload');
    expect(svc).toContain('sudo systemctl enable --now api.service');
    expect(svc).toContain('journalctl -u api.service -f');
    expect(installCommands(defaultState('timer', 'job'))).toContain('systemctl list-timers job.timer');
    expect(installCommands(defaultState('timer', 'job'))).toContain('job.service');
    expect(installCommands(defaultState('socket', 'web'))).toContain('enable --now web.socket');
    expect(installCommands(defaultState('path', 'w'))).toContain('enable --now w.path');
  });

  it('uses an explicit target unit when set, and falls back for an empty name', () => {
    const t = defaultState('timer', '');
    t.values['Timer.Unit'] = 'backup.service';
    const out = installCommands(t);
    expect(out).toContain('backup.service');
    expect(out).toContain('myapp.timer');
  });
});
