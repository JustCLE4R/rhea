import { lazy } from 'react';
import { Cog } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'systemd-unit-builder',
  slug: 'systemd-unit-builder',
  name: 'systemd Unit Builder',
  shortDescription: 'Build .service, .timer, .socket and .path units with hardening presets and a checked schedule.',
  description:
    'Fill in a form to get a systemd unit file with syntax highlighting: hardening presets with every option explained, timer schedule presets and an OnCalendar checker that shows the next runs, and the install commands. Paste an existing unit to edit it; unknown keys and comments are kept.',
  category: 'network',
  keywords: ['systemd', 'unit', 'service', 'timer', 'socket', 'path', 'oncalendar', 'hardening', 'linux', 'daemon', 'cron', 'systemctl'],
  icon: Cog,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
