import { lazy } from 'react';
import { ReceiptText } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'invoice-pdf-generator',
  slug: 'invoice-pdf-generator',
  name: 'Simple Invoice / Receipt PDF Generator',
  shortDescription: 'Build itemized invoices or receipts with tax and discounts and export a crisp PDF locally.',
  description:
    'Create clean, print-ready PDF invoices and receipts with live subtotal, discount, and tax calculations. Everything is generated in your browser — client and billing details stay on your device.',
  category: 'pdf',
  keywords: ['invoice', 'receipt', 'billing', 'quote', 'estimate', 'line items', 'tax'],
  icon: ReceiptText,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
