import { CalendarClock, CircleAlert, Clock, RefreshCw } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  CRON_FIELDS,
  CRON_PRESETS,
  analyzeCron,
  formatRun,
  joinCron,
  localTimeZone,
  sanitizeCronExpressionInput,
  sanitizeCronFieldInput,
  splitCron,
} from './logic';
import { toolMeta } from './meta';

const DEFAULT_EXPRESSION = '0 9 * * 1-5';
const RUN_COUNT = 10;

const COMMON_ZONES = [
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Jakarta',
];

export default function CronGeneratorTool() {
  const id = useId();
  const detectedZone = useMemo(() => localTimeZone(), []);
  const [expression, setExpression] = useState(DEFAULT_EXPRESSION);
  const [timezone, setTimezone] = useState(detectedZone);
  const [use24Hour, setUse24Hour] = useState(true);
  const [now, setNow] = useState(() => new Date());

  const timezoneOptions = useMemo(() => {
    const unique = Array.from(new Set([detectedZone, ...COMMON_ZONES]));
    return unique.map((zone) => ({
      value: zone,
      label: zone === detectedZone && zone !== 'UTC' ? `${zone} (local)` : zone,
    }));
  }, [detectedZone]);

  const presetOptions = useMemo(
    () => [
      { value: '__custom__', label: 'Choose a preset…' },
      ...CRON_PRESETS.map((preset) => ({
        value: preset.expression,
        label: `${preset.label} (${preset.expression})`,
      })),
    ],
    [],
  );

  const analysis = useMemo(
    () => analyzeCron(expression, { now, timezone, use24Hour, count: RUN_COUNT }),
    [expression, now, timezone, use24Hour],
  );

  const fields = useMemo(() => splitCron(expression), [expression]);
  const selectedPreset = useMemo(
    () =>
      CRON_PRESETS.some((preset) => preset.expression === analysis.expression)
        ? analysis.expression
        : '__custom__',
    [analysis.expression],
  );

  function updateExpression(next: string) {
    const sanitized = sanitizeCronExpressionInput(next);
    if (sanitized === null) return;
    setExpression(sanitized);
    setNow(new Date());
  }

  function updateField(index: number, value: string) {
    const fieldDef = CRON_FIELDS[index];
    if (!fieldDef) return;
    const previousValue = fields[index] || '*';
    const sanitized = sanitizeCronFieldInput(value, fieldDef.key, previousValue);
    if (sanitized === null) return;
    const nextFields = fields.map((current, i) => (i === index ? sanitized : current || '*'));
    setExpression(joinCron(nextFields));
    setNow(new Date());
  }

  function reset() {
    setExpression(DEFAULT_EXPRESSION);
    setTimezone(detectedZone);
    setUse24Hour(true);
    setNow(new Date());
  }

  const runsCopyText = useMemo(
    () =>
      analysis.nextRuns
        .map((date) => `${formatRun(date, timezone, use24Hour)} (${date.toISOString()})`)
        .join('\n'),
    [analysis.nextRuns, timezone, use24Hour],
  );

  const isMacro = expression.trim().startsWith('@') && analysis.expression !== '' && !analysis.error;

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setNow(new Date())}
          title="Recalculate next runs from the current time"
        >
          <RefreshCw aria-hidden />
          Refresh times
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption
            label="Preset"
            value={selectedPreset}
            options={presetOptions}
            onValueChange={(value) => {
              if (value !== '__custom__') updateExpression(value);
            }}
            triggerClassName="w-60"
          />
          <SelectOption
            label="Time zone"
            value={timezone}
            options={timezoneOptions}
            onValueChange={setTimezone}
            triggerClassName="w-52"
          />
          <ToggleOption
            label="24-hour time"
            checked={use24Hour}
            onCheckedChange={setUse24Hour}
          />
        </OptionsBar>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`${id}-expr`}>Cron expression</Label>
            <CopyButton value={analysis.expression || expression.trim()} label="Copy expression" variant="ghost" />
          </div>
          <Input
            id={`${id}-expr`}
            value={expression}
            onChange={(event) => updateExpression(event.target.value)}
            placeholder="0 9 * * 1-5 or @daily"
            className="font-mono text-base tracking-wide"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={analysis.error ? true : undefined}
            aria-describedby={analysis.error ? `${id}-expr-error` : `${id}-syntax-hint`}
          />
          {analysis.error ? (
            <p id={`${id}-expr-error`} role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
              <CircleAlert className="size-4 shrink-0" aria-hidden />
              {analysis.error}
            </p>
          ) : (
            <p id={`${id}-syntax-hint`} className="text-xs text-muted-foreground">
              Syntax: <code>*</code> any value · <code>,</code> list (<code>1,15</code>) · <code>-</code> range (
              <code>1-5</code>) · <code>/</code> step (<code>*/15</code>) · macros (<code>@daily</code>,{' '}
              <code>@hourly</code>, <code>@weekly</code>)
            </p>
          )}
        </div>

        <section aria-label="Visual field builder" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-medium">Fields</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {CRON_FIELDS.map((field, index) => {
              const fieldId = `${id}-field-${field.key}`;
              return (
                <div key={field.key} className="flex flex-col gap-1.5">
                  <Label htmlFor={fieldId} className="text-xs font-medium">
                    {field.label}
                  </Label>
                  <Input
                    id={fieldId}
                    value={fields[index] ?? ''}
                    onChange={(event) => updateField(index, event.target.value)}
                    onFocus={(event) => {
                      if (event.currentTarget.value === '*') {
                        event.currentTarget.select();
                      }
                    }}
                    placeholder="*"
                    className="font-mono text-sm"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <span className="text-[11px] text-muted-foreground">{field.hint}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section
          aria-label="Plain-English schedule"
          className="flex flex-col gap-2 rounded-lg border bg-card p-4"
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Human-readable schedule
            </span>
            {isMacro && (
              <Badge variant="secondary" className="font-mono text-xs">
                Expands to: {analysis.expression}
              </Badge>
            )}
          </div>
          {analysis.description ? (
            <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <CalendarClock className="size-5 shrink-0 text-primary" aria-hidden />
              “{analysis.description}”
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {analysis.error
                ? 'Fix the cron expression above to see its plain-English translation.'
                : 'Enter a 5-field cron expression or pick a preset above.'}
            </p>
          )}
        </section>

        {analysis.nextRuns.length > 0 && (
          <section aria-label="Next scheduled runs" className="overflow-x-auto rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <h2 className="flex items-center gap-2 text-sm font-medium">
                <Clock className="size-4 text-muted-foreground" aria-hidden />
                Next {analysis.nextRuns.length} runs ({timezone})
              </h2>
              <CopyButton value={runsCopyText} label="Copy all" variant="ghost" />
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="w-12 px-4 py-2 font-medium">#</th>
                  <th className="px-4 py-2 font-medium">Scheduled time ({timezone})</th>
                  <th className="px-4 py-2 font-medium">ISO 8601 (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {analysis.nextRuns.map((date, index) => (
                  <tr key={date.toISOString()} className="border-b last:border-0">
                    <td className="px-4 py-2 font-mono text-xs text-muted-foreground tabular-nums">
                      {index + 1}
                    </td>
                    <td className="px-4 py-2 font-medium tabular-nums">
                      {formatRun(date, timezone, use24Hour)}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-muted-foreground tabular-nums">
                      {date.toISOString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </ToolPageShell>
  );
}
