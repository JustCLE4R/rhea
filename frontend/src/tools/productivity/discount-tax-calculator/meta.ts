import { lazy } from 'react';
import { Tag } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'discount-tax-calculator',
  slug: 'discount-tax-calculator',
  name: 'Discount & Tax Calculator',
  shortDescription: 'Calculate final price, stacked %/fixed discounts, effective savings, and tax breakdown.',
  description:
    'Compute final price, total savings, effective discount percentage, and tax breakdown with stacked primary/extra discounts and tax-exclusive or tax-inclusive pricing.',
  category: 'productivity',
  keywords: ['discount', 'sale price', 'sales tax', 'vat', 'gst', 'coupon', 'stacked discount'],
  icon: Tag,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
