import { lazy } from 'react';
import { SquareTerminal } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'javascript-playground',
  slug: 'javascript-playground',
  name: 'JavaScript Playground',
  shortDescription: 'Run JavaScript snippets in an isolated sandbox and see console output, errors and timing.',
  description:
    'Write and run JavaScript in a sandboxed worker with its own origin — no network, no access to this page. See console.log/warn/error output with readable objects, error line numbers, top-level await, and an automatic time limit.',
  category: 'developer',
  keywords: ['js', 'repl', 'console', 'run code', 'sandbox', 'snippet', 'node', 'ecmascript', 'scratch', 'eval'],
  icon: SquareTerminal,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
