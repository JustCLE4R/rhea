import { lazy } from 'react';
import { Terminal } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'chmod-calculator',
  slug: 'chmod-calculator',
  name: 'Linux chmod Permissions Calculator',
  shortDescription:
    'Interactive 3×3 rwx permission matrix with octal, symbolic, special bits (setuid/setgid/sticky), and chmod commands.',
  description:
    'Convert bidirectionally between Linux octal modes (755, 0644, 4755), symbolic rwx strings (including s/S/t/T special bits), and an interactive Owner/Group/Other checkbox grid.',
  category: 'network',
  keywords: [
    'chmod',
    'permissions',
    'octal',
    'rwx',
    '755',
    '644',
    '600',
    'setuid',
    'setgid',
    'sticky bit',
    'linux',
    'unix',
  ],
  icon: Terminal,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
