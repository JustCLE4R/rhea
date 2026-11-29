import { Flag, Pause, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_POMODORO_SETTINGS,
  PHASE_LABELS,
  clampDurationMinutes,
  formatCountdownMmSs,
  formatStopwatchTime,
  getNextPomodoroPhase,
  getPhaseDurationSeconds,
  recordStopwatchLap,
  type PomodoroPhase,
  type PomodoroSettings,
  type StopwatchLap,
} from './logic';
import { toolMeta } from './meta';

/** Synthesizes a gentle two-note chime via Web Audio API with graceful fallback. */
function playCompletionChime(): void {
  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [523.25, 659.25]; // C5 -> E5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.45);
    });

    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1200);
  } catch {
    // Graceful no-op when Web Audio is blocked or unavailable
  }
}

export default function PomodoroTimerTool() {
  const id = useId();
  const baseDocTitle = `${toolMeta.name} · Tools`;

  const [tab, setTab] = useState<'pomodoro' | 'stopwatch'>('pomodoro');

  // Pomodoro state
  const [settings, setSettings] = useState<PomodoroSettings>(DEFAULT_POMODORO_SETTINGS);
  const [phase, setPhase] = useState<PomodoroPhase>('work');
  const [secondsLeft, setSecondsLeft] = useState(() =>
    getPhaseDurationSeconds('work', DEFAULT_POMODORO_SETTINGS),
  );
  const [pomoRunning, setPomoRunning] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);
  const [muted, setMuted] = useState(false);

  const mutedRef = useRef(muted);
  const phaseRef = useRef(phase);
  const completedRef = useRef(completedSessions);
  const settingsRef = useRef(settings);

  // Sync refs inside effects/handlers without calling setState in effects
  useEffect(() => {
    mutedRef.current = muted;
    phaseRef.current = phase;
    completedRef.current = completedSessions;
    settingsRef.current = settings;
  }, [muted, phase, completedSessions, settings]);

  // Pomodoro tick interval
  useEffect(() => {
    if (!pomoRunning) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;
        if (!mutedRef.current) playCompletionChime();
        const transition = getNextPomodoroPhase(
          phaseRef.current,
          completedRef.current,
          settingsRef.current.sessionsBeforeLongBreak,
        );
        setPhase(transition.nextPhase);
        setCompletedSessions(transition.nextCompletedWorkSessions);
        setPomoRunning(false);
        return getPhaseDurationSeconds(transition.nextPhase, settingsRef.current);
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [pomoRunning]);

  // Live document.title countdown while Pomodoro is actively running; restores cleanly on pause/reset/unmount
  useEffect(() => {
    if (!pomoRunning) {
      document.title = baseDocTitle;
      return;
    }
    document.title = `${formatCountdownMmSs(secondsLeft)} (${PHASE_LABELS[phase]}) · ${baseDocTitle}`;
    return () => {
      document.title = baseDocTitle;
    };
  }, [pomoRunning, secondsLeft, phase, baseDocTitle]);

  // Stopwatch state
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [laps, setLaps] = useState<StopwatchLap[]>([]);
  const swStartAnchorRef = useRef<number>(0);

  useEffect(() => {
    if (!swRunning) return;
    const timer = setInterval(() => {
      setSwElapsedMs(performance.now() - swStartAnchorRef.current);
    }, 30);
    return () => clearInterval(timer);
  }, [swRunning]);

  function selectPhase(next: PomodoroPhase) {
    setPomoRunning(false);
    setPhase(next);
    setSecondsLeft(getPhaseDurationSeconds(next, settings));
  }

  function handleSkipPhase() {
    const transition = getNextPomodoroPhase(
      phase,
      completedSessions,
      settings.sessionsBeforeLongBreak,
    );
    setPomoRunning(false);
    setPhase(transition.nextPhase);
    setCompletedSessions(transition.nextCompletedWorkSessions);
    setSecondsLeft(getPhaseDurationSeconds(transition.nextPhase, settings));
  }

  function updateSetting(key: keyof PomodoroSettings, rawVal: number) {
    const clamped = clampDurationMinutes(rawVal, DEFAULT_POMODORO_SETTINGS[key]);
    const nextSettings = { ...settings, [key]: clamped };
    setSettings(nextSettings);
    if (!pomoRunning) {
      setSecondsLeft(getPhaseDurationSeconds(phase, nextSettings));
    }
  }

  function toggleStopwatch() {
    if (swRunning) {
      setSwRunning(false);
    } else {
      swStartAnchorRef.current = performance.now() - swElapsedMs;
      setSwRunning(true);
    }
  }

  function handleResetAll() {
    setPomoRunning(false);
    setSettings(DEFAULT_POMODORO_SETTINGS);
    setPhase('work');
    setSecondsLeft(getPhaseDurationSeconds('work', DEFAULT_POMODORO_SETTINGS));
    setCompletedSessions(0);
    setMuted(false);

    setSwRunning(false);
    setSwElapsedMs(0);
    setLaps([]);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleResetAll}>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === 'pomodoro' || v === 'stopwatch') setTab(v);
        }}
        className="flex flex-col gap-5"
      >
        <TabsList>
          <TabsTrigger value="pomodoro">Pomodoro Timer</TabsTrigger>
          <TabsTrigger value="stopwatch">Focus Stopwatch</TabsTrigger>
        </TabsList>

        {/* TAB 1: POMODORO */}
        <TabsContent value="pomodoro" className="mt-0 flex flex-col gap-4">
          <section className="flex flex-col items-center gap-5 rounded-lg border bg-card p-6">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(['work', 'short-break', 'long-break'] as const).map((p) => (
                <Button
                  key={p}
                  type="button"
                  size="sm"
                  variant={phase === p ? 'default' : 'outline'}
                  aria-pressed={phase === p}
                  onClick={() => selectPhase(p)}
                >
                  {PHASE_LABELS[p]}
                </Button>
              ))}
            </div>

            <div
              role="timer"
              aria-live="off"
              className="font-mono text-6xl font-bold tracking-tight tabular-nums sm:text-7xl"
            >
              {formatCountdownMmSs(secondsLeft)}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <Badge variant="secondary">
                Completed focus sessions: {completedSessions}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-pressed={muted}
                onClick={() => setMuted((m) => !m)}
              >
                {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
                {muted ? 'Chime muted' : 'Chime on'}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button type="button" size="lg" onClick={() => setPomoRunning((r) => !r)}>
                {pomoRunning ? (
                  <>
                    <Pause aria-hidden />
                    Pause
                  </>
                ) : (
                  <>
                    <Play aria-hidden />
                    Start
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => {
                  setPomoRunning(false);
                  setSecondsLeft(getPhaseDurationSeconds(phase, settings));
                }}
              >
                <RotateCcw aria-hidden />
                Reset phase
              </Button>

              <Button type="button" variant="outline" size="lg" onClick={handleSkipPhase}>
                <SkipForward aria-hidden />
                Skip
              </Button>
            </div>
          </section>

          <OptionsBar>
            <div className="flex items-center gap-2">
              <Label htmlFor={`${id}-work`} className="text-sm text-muted-foreground">
                Focus (min)
              </Label>
              <Input
                id={`${id}-work`}
                type="number"
                min={1}
                max={180}
                value={settings.workMinutes}
                onChange={(e) => updateSetting('workMinutes', Number(e.target.value || 1))}
                className="h-8 w-20 font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <Label htmlFor={`${id}-sb`} className="text-sm text-muted-foreground">
                Short break (min)
              </Label>
              <Input
                id={`${id}-sb`}
                type="number"
                min={1}
                max={180}
                value={settings.shortBreakMinutes}
                onChange={(e) => updateSetting('shortBreakMinutes', Number(e.target.value || 1))}
                className="h-8 w-20 font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <Label htmlFor={`${id}-lb`} className="text-sm text-muted-foreground">
                Long break (min)
              </Label>
              <Input
                id={`${id}-lb`}
                type="number"
                min={1}
                max={180}
                value={settings.longBreakMinutes}
                onChange={(e) => updateSetting('longBreakMinutes', Number(e.target.value || 1))}
                className="h-8 w-20 font-mono"
              />
            </div>
          </OptionsBar>
        </TabsContent>

        {/* TAB 2: STOPWATCH */}
        <TabsContent value="stopwatch" className="mt-0 flex flex-col gap-4">
          <section className="flex flex-col items-center gap-5 rounded-lg border bg-card p-6">
            <div className="font-mono text-5xl font-bold tracking-tight tabular-nums sm:text-6xl">
              {formatStopwatchTime(swElapsedMs)}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button type="button" size="lg" onClick={toggleStopwatch}>
                {swRunning ? (
                  <>
                    <Pause aria-hidden />
                    Pause
                  </>
                ) : (
                  <>
                    <Play aria-hidden />
                    Start
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={swElapsedMs <= 0}
                onClick={() => setLaps((prev) => recordStopwatchLap(prev, swElapsedMs))}
              >
                <Flag aria-hidden />
                Lap
              </Button>

              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={swElapsedMs === 0 && laps.length === 0}
                onClick={() => {
                  setSwRunning(false);
                  setSwElapsedMs(0);
                  setLaps([]);
                }}
              >
                <RotateCcw aria-hidden />
                Clear
              </Button>
            </div>
          </section>

          {laps.length > 0 && (
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <h2 className="text-sm font-semibold">Recorded Laps</h2>
              <div className="max-h-72 overflow-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="border-b bg-muted/40 text-right text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Lap</th>
                      <th className="px-3 py-2 font-medium">Split</th>
                      <th className="px-3 py-2 font-medium">Cumulative</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-mono text-xs tabular-nums">
                    {laps.map((lap) => (
                      <tr key={lap.lapNumber}>
                        <td className="px-3 py-1.5 text-left text-muted-foreground">
                          #{lap.lapNumber}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          +{formatStopwatchTime(lap.splitMs)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold">
                          {formatStopwatchTime(lap.totalMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
