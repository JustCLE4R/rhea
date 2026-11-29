/**
 * Pure Pomodoro phase transitions, clock formatting, and stopwatch lap math.
 */

export type PomodoroPhase = 'work' | 'short-break' | 'long-break';

export interface PomodoroSettings {
  workMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  sessionsBeforeLongBreak: number;
}

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
};

export const PHASE_LABELS: Readonly<Record<PomodoroPhase, string>> = {
  work: 'Focus',
  'short-break': 'Short Break',
  'long-break': 'Long Break',
};

export interface StopwatchLap {
  lapNumber: number;
  splitMs: number;
  totalMs: number;
}

export function clampDurationMinutes(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(180, Math.max(1, Math.round(raw)));
}

export function getPhaseDurationSeconds(
  phase: PomodoroPhase,
  settings: PomodoroSettings,
): number {
  if (phase === 'work') return clampDurationMinutes(settings.workMinutes, 25) * 60;
  if (phase === 'short-break') return clampDurationMinutes(settings.shortBreakMinutes, 5) * 60;
  return clampDurationMinutes(settings.longBreakMinutes, 15) * 60;
}

export function getNextPomodoroPhase(
  currentPhase: PomodoroPhase,
  completedWorkSessions: number,
  sessionsBeforeLongBreak = 4,
): { nextPhase: PomodoroPhase; nextCompletedWorkSessions: number } {
  if (currentPhase === 'work') {
    const updated = completedWorkSessions + 1;
    const interval = Math.max(2, Math.round(sessionsBeforeLongBreak));
    const nextPhase: PomodoroPhase = updated % interval === 0 ? 'long-break' : 'short-break';
    return { nextPhase, nextCompletedWorkSessions: updated };
  }
  return { nextPhase: 'work', nextCompletedWorkSessions: completedWorkSessions };
}

export function formatCountdownMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatStopwatchTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const centis = Math.floor((safe % 1000) / 10);

  const mmsscc = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mmsscc}` : mmsscc;
}

export function recordStopwatchLap(
  existingLaps: readonly StopwatchLap[],
  currentElapsedMs: number,
): StopwatchLap[] {
  const prevTotal = existingLaps[0]?.totalMs ?? 0;
  const splitMs = Math.max(0, currentElapsedMs - prevTotal);
  const nextLap: StopwatchLap = {
    lapNumber: existingLaps.length + 1,
    splitMs,
    totalMs: currentElapsedMs,
  };
  return [nextLap, ...existingLaps];
}
