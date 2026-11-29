import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POMODORO_SETTINGS,
  formatCountdownMmSs,
  formatStopwatchTime,
  getNextPomodoroPhase,
  getPhaseDurationSeconds,
  recordStopwatchLap,
} from './logic';

describe('pomodoro-timer logic', () => {
  it('computes Pomodoro phase durations and cycles short/long breaks accurately', () => {
    expect(getPhaseDurationSeconds('work', DEFAULT_POMODORO_SETTINGS)).toBe(1500);

    const after1 = getNextPomodoroPhase('work', 0, 4);
    expect(after1).toEqual({ nextPhase: 'short-break', nextCompletedWorkSessions: 1 });

    const afterBreak = getNextPomodoroPhase('short-break', 1, 4);
    expect(afterBreak).toEqual({ nextPhase: 'work', nextCompletedWorkSessions: 1 });

    const after4th = getNextPomodoroPhase('work', 3, 4);
    expect(after4th).toEqual({ nextPhase: 'long-break', nextCompletedWorkSessions: 4 });
  });

  it('formats countdowns, stopwatch centiseconds, and split laps cleanly', () => {
    expect(formatCountdownMmSs(1500)).toBe('25:00');
    expect(formatCountdownMmSs(65)).toBe('01:05');
    expect(formatCountdownMmSs(-3)).toBe('00:00');

    expect(formatStopwatchTime(62_340)).toBe('01:02.34');
    expect(formatStopwatchTime(3_661_050)).toBe('01:01:01.05');

    const laps1 = recordStopwatchLap([], 12_500);
    const laps2 = recordStopwatchLap(laps1, 30_000);
    expect(laps2[0]).toEqual({ lapNumber: 2, splitMs: 17_500, totalMs: 30_000 });
  });
});
