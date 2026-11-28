import { lazy } from 'react';
import { Container } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'docker-run-to-compose',
  slug: 'docker-run-to-compose',
  name: 'Docker Run to Compose Converter',
  shortDescription: 'Convert docker run CLI commands into formatted docker-compose.yml files.',
  description:
    'Parse single-line or multi-line docker run commands — ports, volumes, named volumes, environment variables, restart policies, networks, labels, and commands — into a clean Compose YAML file.',
  category: 'developer',
  keywords: [
    'docker',
    'docker run',
    'docker-compose',
    'compose',
    'yaml',
    'container',
    'composerize',
    'devops',
  ],
  icon: Container,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
