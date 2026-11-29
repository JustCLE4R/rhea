import { lazy } from 'react';
import { Landmark } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'loan-calculator',
  slug: 'loan-calculator',
  name: 'Loan / Mortgage & Compound Interest Calculator',
  shortDescription: 'Calculate monthly loan payments with CSV amortization and compound interest growth.',
  description:
    'Two-in-one financial calculator: fixed-rate loan/mortgage payments with full amortization schedule + CSV export, and compound interest growth with monthly contributions and yearly breakdown.',
  category: 'productivity',
  keywords: ['loan', 'mortgage', 'amortization', 'compound interest', 'apr', 'monthly payment', 'savings'],
  icon: Landmark,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
