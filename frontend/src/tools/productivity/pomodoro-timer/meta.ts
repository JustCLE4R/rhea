import { lazy } from 'react';
import { Timer } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pomodoro-timer',
  slug: 'pomodoro-timer',
  name: 'Pomodoro Timer & Focus Stopwatch',
  shortDescription: 'Customizable Pomodoro timer with tab-title countdown, Web Audio chime, and lap stopwatch.',
  description:
    'Stay focused with a customizable Pomodoro work/break timer (live tab-title countdown and subtle Web Audio completion chime) plus a precision stopwatch with split laps.',
  category: 'productivity',
  keywords: ['pomodoro', 'focus timer', 'stopwatch', 'countdown', 'laps', 'productivity timer'],
  icon: Timer,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
