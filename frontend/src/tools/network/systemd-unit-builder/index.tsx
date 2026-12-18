import { useId, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  HARDENING_OPTIONS,
  HARDENING_PRESETS,
  SCHEDULE_PRESETS,
  UNIT_TYPES,
  defaultState,
  hardeningValues,
  installCommands,
  nextRuns,
  parseUnit,
  renderUnit,
  unitFileName,
  validateOnCalendar,
  validateState,
  type HardeningPresetId,
  type Issue,
  type UnitBase,
  type UnitState,
  type UnitType,
} from './logic';
import { toolMeta } from './meta';

const NONE = '__none__';
const PRESET_IDS = Object.keys(HARDENING_PRESETS) as HardeningPresetId[];

function initial(): { state: UnitState; base: UnitBase | null; text: string } {
  const state = defaultState('service');
  return { state, base: null, text: renderUnit(state) };
}

export default function SystemdUnitBuilderTool() {
  const ids = useId();
  const [init] = useState(initial);
  const [state, setState] = useState<UnitState>(init.state);
  const [base, setBase] = useState<UnitBase | null>(init.base);
  const [text, setText] = useState(init.text);
  const [note, setNote] = useState<string | null>(null);

  const issues = useMemo(() => validateState(state), [state]);
  const commands = useMemo(() => installCommands(state), [state]);
  const issueFor = (field: string): Issue | undefined => issues.find((i) => i.field === field);
  const errors = issues.filter((i) => i.level === 'error');

  function apply(next: UnitState, nextBase: UnitBase | null = base) {
    setState(next);
    setText(renderUnit(next, nextBase));
    setNote(null);
  }

  function setValue(id: string, value: string) {
    apply({ ...state, values: { ...state.values, [id]: value } });
  }

  function setValues(patch: Record<string, string>) {
    apply({ ...state, values: { ...state.values, ...patch } });
  }

  function changeType(type: UnitType) {
    if (type === state.type) return;
    setBase(null);
    apply(defaultState(type, state.name), null);
  }

  /** The editor is the way to paste: whatever it holds is read back into the form. */
  function handleEditorChange(value: string) {
    setText(value);
    const parsed = parseUnit(value, state.name);
    if (parsed.ok) {
      setState(parsed.state);
      setBase(parsed.base);
      setNote(
        parsed.unknownKeys.length > 0
          ? `${parsed.unknownKeys.length} setting${parsed.unknownKeys.length === 1 ? '' : 's'} the form doesn’t cover will be kept as they are: ${parsed.unknownKeys.slice(0, 6).join(', ')}${parsed.unknownKeys.length > 6 ? '…' : ''}.`
          : null,
      );
    } else {
      setNote(`The form was not updated: ${parsed.error}`);
    }
  }

  function handleReset() {
    const fresh = initial();
    setState(fresh.state);
    setBase(null);
    setText(fresh.text);
    setNote(null);
  }

  const activePreset =
    state.type === 'service'
      ? PRESET_IDS.find((p) => {
          const want = hardeningValues(p);
          return HARDENING_OPTIONS.every((o) => (state.values[`Service.${o.key}`] ?? '') === want[o.key]);
        })
      : undefined;

  const calendarLines = (state.values['Timer.OnCalendar'] ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const firstCalendar = calendarLines[0] ? validateOnCalendar(calendarLines[0]) : null;
  const runs = useMemo(
    () => (firstCalendar?.ok ? nextRuns(firstCalendar.spec, new Date(), 5) : null),
    [firstCalendar],
  );

  const fileName = unitFileName(state);

  // ── Small field helpers ────────────────────────────────────────────────────
  const err = (field: string) => {
    const i = issueFor(field);
    return i ? (
      <p
        id={`${ids}-${field}-msg`}
        role={i.level === 'error' ? 'alert' : undefined}
        className={cn('text-xs', i.level === 'error' ? 'text-destructive' : 'text-amber-600 dark:text-amber-500')}
      >
        {i.message}
      </p>
    ) : null;
  };

  const text1 = (id: string, label: string, placeholder = '', hint?: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${ids}-${id}`}>{label}</Label>
      <Input
        id={`${ids}-${id}`}
        value={state.values[id] ?? ''}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={issueFor(id)?.level === 'error'}
        aria-describedby={issueFor(id) ? `${ids}-${id}-msg` : undefined}
        onChange={(e) => setValue(id, e.target.value)}
        className="font-mono text-sm"
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {err(id)}
    </div>
  );

  const lines1 = (id: string, label: string, placeholder = '', hint?: string, rows = 2) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${ids}-${id}`}>{label}</Label>
      <Textarea
        id={`${ids}-${id}`}
        rows={rows}
        value={state.values[id] ?? ''}
        placeholder={placeholder}
        spellCheck={false}
        aria-invalid={issueFor(id)?.level === 'error'}
        aria-describedby={issueFor(id) ? `${ids}-${id}-msg` : undefined}
        onChange={(e) => setValue(id, e.target.value)}
        className="font-mono text-sm"
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {err(id)}
    </div>
  );

  const choice = (id: string, label: string, options: readonly string[], hint?: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${ids}-${id}`}>{label}</Label>
      <Select
        value={(state.values[id] ?? '') === '' ? NONE : (state.values[id] ?? '')}
        onValueChange={(v) => setValue(id, v === NONE ? '' : v)}
      >
        <SelectTrigger id={`${ids}-${id}`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>(not set)</SelectItem>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  const flag = (id: string, label: string, hint?: string) => (
    <div className="flex items-start gap-2">
      <Switch
        id={`${ids}-${id}`}
        checked={(state.values[id] ?? '') !== ''}
        onCheckedChange={(on) => setValue(id, on ? 'yes' : '')}
        className="mt-0.5"
      />
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={`${ids}-${id}`}>{label}</Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        {err(id)}
      </div>
    </div>
  );

  const card = (title: string, children: React.ReactNode, aside?: React.ReactNode) => (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3">
          <Tabs value={state.type} onValueChange={(v) => changeType(UNIT_TYPES.find((t) => t === v) ?? 'service')}>
            <TabsList aria-label="Unit type">
              {UNIT_TYPES.map((t) => (
                <TabsTrigger key={t} value={t}>
                  .{t}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex items-center gap-2">
            <Label htmlFor={`${ids}-name`}>Unit name</Label>
            <Input
              id={`${ids}-name`}
              className="h-9 w-44 font-mono text-sm"
              value={state.name}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={issueFor('name') !== undefined}
              aria-describedby={issueFor('name') ? `${ids}-name-msg` : undefined}
              onChange={(e) => apply({ ...state, name: e.target.value })}
            />
            <Badge variant="secondary" className="font-mono">
              {fileName}
            </Badge>
          </div>
          {err('name')}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            {card(
              'Unit',
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  {text1('Unit.Description', 'Description', 'What this unit does')}
                </div>
                {text1('Unit.After', 'After', 'network.target', 'Start after these units (space-separated).')}
                {text1('Unit.Wants', 'Wants', '', 'Pull these in, but do not fail without them.')}
                {text1('Unit.Requires', 'Requires', '', 'Hard dependencies.')}
                {text1('Unit.Documentation', 'Documentation', 'https://example.com/docs')}
              </div>,
            )}

            {state.type === 'service' &&
              card(
                'Service',
                <div className="grid gap-3 sm:grid-cols-2">
                  {choice('Service.Type', 'Type', ['simple', 'exec', 'forking', 'oneshot', 'notify', 'idle'], 'simple: the command stays in the foreground.')}
                  {choice('Service.Restart', 'Restart', ['no', 'on-failure', 'always', 'on-abnormal', 'on-success'])}
                  <div className="sm:col-span-2">
                    {lines1('Service.ExecStart', 'ExecStart', '/usr/local/bin/myapp --serve', 'Absolute path to the command. One line per command (oneshot only).')}
                  </div>
                  {lines1('Service.ExecStartPre', 'ExecStartPre', '', 'Runs before ExecStart.')}
                  {lines1('Service.ExecReload', 'ExecReload', '/bin/kill -HUP $MAINPID', 'Runs on systemctl reload.')}
                  {text1('Service.RestartSec', 'RestartSec', '5s')}
                  {text1('Service.WorkingDirectory', 'WorkingDirectory', '/opt/myapp')}
                  {text1('Service.User', 'User', 'myapp')}
                  {text1('Service.Group', 'Group', 'myapp')}
                  {lines1('Service.Environment', 'Environment', 'NODE_ENV=production', 'One KEY=value per line.')}
                  {lines1('Service.EnvironmentFile', 'EnvironmentFile', '-/etc/default/myapp', 'A leading - means the file may be missing.')}
                </div>,
              )}

            {state.type === 'service' &&
              card(
                'Hardening',
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <div role="group" aria-label="Hardening preset" className="flex flex-wrap gap-2">
                      {PRESET_IDS.map((p) => (
                        <Button
                          key={p}
                          type="button"
                          size="sm"
                          variant={activePreset === p ? 'default' : 'outline'}
                          aria-pressed={activePreset === p}
                          onClick={() => {
                            const want = hardeningValues(p);
                            setValues(Object.fromEntries(HARDENING_OPTIONS.map((o) => [`Service.${o.key}`, want[o.key] ?? ''])));
                          }}
                        >
                          {HARDENING_PRESETS[p].label}
                        </Button>
                      ))}
                      {activePreset === undefined && <Badge variant="secondary">Custom</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {activePreset ? HARDENING_PRESETS[activePreset].explain : 'A mix of options. Pick a preset to start over.'}
                    </p>
                  </div>
                  <ul className="flex flex-col gap-3">
                    {HARDENING_OPTIONS.map((o) => {
                      const id = `Service.${o.key}`;
                      const hint = `${o.explain}${o.caution ? ` Caution: ${o.caution}` : ''}`;
                      return (
                        <li key={o.key}>
                          {o.kind === 'flag' ? (
                            flag(id, `${o.label} (${o.key}=yes)`, hint)
                          ) : (
                            choice(id, `${o.label} (${o.key})`, o.choices ?? [], hint)
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {text1('Service.ReadWritePaths', 'Read-write paths', '/var/lib/myapp /var/log/myapp', 'Directories the service may still write to under ProtectSystem=strict.')}
                </div>,
              )}

            {state.type === 'timer' &&
              card(
                'Timer',
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <Label id={`${ids}-sched`}>Schedule presets</Label>
                    <div role="group" aria-labelledby={`${ids}-sched`} className="flex flex-wrap gap-2">
                      {SCHEDULE_PRESETS.map((p) => (
                        <Button
                          key={p.id}
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setValues({
                              'Timer.OnCalendar': p.set.OnCalendar ?? '',
                              'Timer.OnBootSec': p.set.OnBootSec ?? '',
                              'Timer.OnUnitActiveSec': p.set.OnUnitActiveSec ?? '',
                            })
                          }
                        >
                          {p.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  {lines1('Timer.OnCalendar', 'OnCalendar', '*-*-* 02:30:00', 'Calendar schedule, one per line. Checked as you type.')}
                  {firstCalendar?.ok && (
                    <div className="flex flex-col gap-1 rounded-md border bg-muted/40 px-3 py-2 text-xs" aria-live="polite">
                      <p>
                        <span className="font-medium">Reads as:</span> {firstCalendar.summary}
                      </p>
                      {runs === null ? (
                        <p className="text-muted-foreground">
                          Next run times are not shown for this time zone. Check them with systemd-analyze calendar.
                        </p>
                      ) : runs.length === 0 ? (
                        <p className="text-muted-foreground">This schedule never runs in the next 12 years.</p>
                      ) : (
                        <>
                          <p className="font-medium">Next runs (your local time{firstCalendar.spec.utc ? ', shown from a UTC schedule' : ''}):</p>
                          <ul className="font-mono">
                            {runs.map((d) => (
                              <li key={d.getTime()}>{d.toLocaleString()}</li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {text1('Timer.OnBootSec', 'OnBootSec', '5min', 'Time after boot.')}
                    {text1('Timer.OnUnitActiveSec', 'OnUnitActiveSec', '1h', 'Time after the service last ran.')}
                    {text1('Timer.RandomizedDelaySec', 'RandomizedDelaySec', '10min', 'Random delay to spread load.')}
                    {text1('Timer.Unit', 'Unit', '', 'Defaults to a service with the same name.')}
                  </div>
                  {flag('Timer.Persistent', 'Persistent', 'Run missed jobs after the machine was off (OnCalendar only).')}
                </div>,
              )}

            {state.type === 'socket' &&
              card(
                'Socket',
                <div className="grid gap-3 sm:grid-cols-2">
                  {lines1('Socket.ListenStream', 'ListenStream', '127.0.0.1:8080', 'TCP port, host:port or a /run/….sock path.')}
                  {lines1('Socket.ListenDatagram', 'ListenDatagram', '', 'UDP port or datagram socket.')}
                  {text1('Socket.SocketMode', 'SocketMode', '0660')}
                  {text1('Socket.SocketUser', 'SocketUser', '')}
                  {text1('Socket.SocketGroup', 'SocketGroup', '')}
                  {text1('Socket.Service', 'Service', '', 'Defaults to a service with the same name.')}
                  <div className="sm:col-span-2">{flag('Socket.Accept', 'Accept', 'Start one service instance per connection (needs a template service).')}</div>
                </div>,
              )}

            {state.type === 'path' &&
              card(
                'Path',
                <div className="grid gap-3 sm:grid-cols-2">
                  {lines1('Path.PathChanged', 'PathChanged', '/var/spool/myapp', 'Fires when the file is closed after a change.')}
                  {lines1('Path.PathModified', 'PathModified', '', 'Fires on every write.')}
                  {lines1('Path.PathExists', 'PathExists', '')}
                  {lines1('Path.PathExistsGlob', 'PathExistsGlob', '')}
                  {lines1('Path.DirectoryNotEmpty', 'DirectoryNotEmpty', '')}
                  {text1('Path.Unit', 'Unit', '', 'Defaults to a service with the same name.')}
                  <div className="sm:col-span-2">{flag('Path.MakeDirectory', 'MakeDirectory', 'Create the watched directories if missing.')}</div>
                </div>,
              )}

            {card(
              'Install',
              <div className="grid gap-3 sm:grid-cols-2">
                {text1('Install.WantedBy', 'WantedBy', 'multi-user.target', 'The target that enables this unit at boot.')}
              </div>,
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <CodeEditor
              label={`${fileName} (edit or paste a unit here)`}
              language="ini"
              value={text}
              onChange={handleEditorChange}
              downloadFileName={fileName}
              minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
              placeholder="Paste an existing unit file to edit it in the form."
              wordWrap={false}
            />
            {note && (
              <p role="status" className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {note}
              </p>
            )}
            {errors.length > 0 && (
              <div role="status" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {errors.length} problem{errors.length === 1 ? '' : 's'} to fix before installing: {errors[0]?.message}
              </div>
            )}
            <CodeEditor
              label="Install commands"
              language="plain"
              value={commands}
              readOnly
              minHeightClassName="min-h-40"
              lineNumbers={false}
            />
          </div>
        </div>
      </div>
    </ToolPageShell>
  );
}
