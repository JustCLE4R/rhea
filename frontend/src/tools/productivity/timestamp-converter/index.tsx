import { Pause, Play } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  COMMON_TIMEZONES,
  parseTimestampInput,
  wallTimeToEpochMs,
  type TimestampUnitMode,
} from './logic';
import { toolMeta } from './meta';

const UNIT_OPTIONS: readonly { value: TimestampUnitMode; label: string }[] = [
  { value: 'auto', label: 'Auto-detect (s / ms / ISO)' },
  { value: 'seconds', label: 'Unix Seconds (s)' },
  { value: 'milliseconds', label: 'Unix Milliseconds (ms)' },
];

const TZ_OPTIONS = COMMON_TIMEZONES.map((tz) => ({ value: tz, label: tz }));

export default function TimestampConverterTool() {
  const inputId = useId();
  const wallDateId = useId();
  const wallTimeId = useId();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);

  const [rawInput, setRawInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [unitMode, setUnitMode] = useState<TimestampUnitMode>('auto');
  const [timeZone, setTimeZone] = useState<string>('UTC');

  const [wallDate, setWallDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [wallTime, setWallTime] = useState('12:00:00');

  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => clearInterval(id);
  }, [paused]);

  const parsed = useMemo(
    () => parseTimestampInput(rawInput, unitMode, timeZone, new Date(nowMs)),
    [rawInput, unitMode, timeZone, nowMs],
  );

  const wallConverted = useMemo(
    () => wallTimeToEpochMs(wallDate, wallTime, timeZone),
    [wallDate, wallTime, timeZone],
  );

  function handleReset() {
    const fresh = Date.now();
    setNowMs(fresh);
    setPaused(false);
    setRawInput(String(Math.floor(fresh / 1000)));
    setUnitMode('auto');
    setTimeZone('UTC');
    setWallDate(new Date(fresh).toISOString().slice(0, 10));
    setWallTime('12:00:00');
  }

  const liveSeconds = Math.floor(nowMs / 1000);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        {/* Live Epoch Clock */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <p className="text-xs text-muted-foreground">Current Unix Seconds</p>
              <div className="mt-0.5 flex items-center gap-2">
                <code className="font-mono text-lg font-semibold tabular-nums">{liveSeconds}</code>
                <CopyButton value={String(liveSeconds)} variant="ghost" />
              </div>
            </div>

            <div>
              <p className="text-xs text-muted-foreground">Current Unix Milliseconds</p>
              <div className="mt-0.5 flex items-center gap-2">
                <code className="font-mono text-lg font-semibold tabular-nums">{nowMs}</code>
                <CopyButton value={String(nowMs)} variant="ghost" />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRawInput(String(liveSeconds))}
            >
              Use current epoch
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? (
                <>
                  <Play aria-hidden />
                  Resume clock
                </>
              ) : (
                <>
                  <Pause aria-hidden />
                  Pause clock
                </>
              )}
            </Button>
          </div>
        </section>

        {/* Options */}
        <OptionsBar>
          <SelectOption
            label="Input interpretation"
            value={unitMode}
            options={UNIT_OPTIONS}
            onValueChange={setUnitMode}
            triggerClassName="w-56"
          />
          <SelectOption
            label="Target timezone"
            value={timeZone}
            options={TZ_OPTIONS}
            onValueChange={setTimeZone}
            triggerClassName="w-52"
          />
        </OptionsBar>

        {/* Timestamp / ISO -> Date */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={inputId}>Timestamp or ISO-8601 date string</Label>
            <Input
              id={inputId}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              aria-invalid={Boolean(parsed.error)}
              placeholder="e.g. 1700000000, 1700000000000, or 2026-03-15T14:30:00Z"
              className="font-mono"
            />
          </div>

          {parsed.error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {parsed.error}
            </div>
          )}

          {parsed.info && (
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { label: 'Unix Seconds', value: String(parsed.info.epochSeconds) },
                { label: 'Unix Milliseconds', value: String(parsed.info.epochMs) },
                { label: 'ISO-8601 (UTC)', value: parsed.info.isoUtc },
                { label: `ISO-8601 (${timeZone})`, value: parsed.info.zonedIsoOffset },
                { label: `Formatted (${timeZone})`, value: parsed.info.zonedFormatted },
                { label: 'Relative to clock', value: parsed.info.relativeText },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{row.label}</p>
                    <p className="mt-0.5 truncate font-mono text-sm font-medium">{row.value}</p>
                  </div>
                  <CopyButton value={row.value} variant="ghost" />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Wall-Clock Date in Selected Timezone -> Epoch */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Wall-Clock Date & Time → Unix Timestamp</h2>
            <Badge variant="outline" className="font-mono text-xs">
              Zone: {timeZone}
            </Badge>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={wallDateId}>Date (YYYY-MM-DD)</Label>
              <Input
                id={wallDateId}
                type="date"
                value={wallDate}
                onChange={(e) => setWallDate(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={wallTimeId}>Time (HH:mm:ss)</Label>
              <Input
                id={wallTimeId}
                type="time"
                step={1}
                value={wallTime}
                onChange={(e) => setWallTime(e.target.value)}
              />
            </div>
          </div>

          {wallConverted.error ? (
            <p role="alert" className="text-xs text-destructive">
              {wallConverted.error}
            </p>
          ) : (
            wallConverted.epochMs !== null && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2.5">
                  <div>
                    <p className="text-xs text-muted-foreground">Epoch Seconds</p>
                    <p className="font-mono text-sm font-semibold">
                      {Math.floor(wallConverted.epochMs / 1000)}
                    </p>
                  </div>
                  <CopyButton
                    value={String(Math.floor(wallConverted.epochMs / 1000))}
                    variant="ghost"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2.5">
                  <div>
                    <p className="text-xs text-muted-foreground">Epoch Milliseconds</p>
                    <p className="font-mono text-sm font-semibold">{wallConverted.epochMs}</p>
                  </div>
                  <CopyButton value={String(wallConverted.epochMs)} variant="ghost" />
                </div>
              </div>
            )
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
