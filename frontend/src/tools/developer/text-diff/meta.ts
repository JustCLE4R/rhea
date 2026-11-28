import { lazy } from 'react';
import { GitCompareArrows } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'text-diff',
  slug: 'text-diff',
  name: 'Text & Code Diff Checker',
  shortDescription: 'Compare two texts side by side or inline, ignoring whitespace or case.',
  description:
    'Compare two versions of text or code line by line. Switch between side-by-side and unified views, ignore whitespace or case differences, and export a unified patch.',
  category: 'developer',
  keywords: ['diff', 'compare', 'difference', 'text compare', 'code compare', 'patch', 'changes', 'merge', 'side by side'],
  icon: GitCompareArrows,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
