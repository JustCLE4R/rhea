import { lazy } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'secret-scanner',
  slug: 'secret-scanner',
  name: 'Secret Scanner',
  shortDescription: 'Find leaked API keys, tokens, private keys and passwords in text — locally, with masked results.',
  description:
    'Paste config, .env files, logs, code or diffs to detect AWS, GitHub, GitLab, Stripe, Slack, Google, OpenAI and other credentials, private keys, JWTs and high-entropy passwords. Findings are masked, with line numbers and severity; nothing leaves your browser.',
  category: 'developer',
  keywords: ['leak', 'credentials', 'api key', 'token', 'gitleaks', 'trufflehog', 'password', 'env', 'audit', 'entropy'],
  icon: ShieldAlert,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
