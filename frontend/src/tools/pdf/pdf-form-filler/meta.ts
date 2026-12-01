import { lazy } from 'react';
import { ClipboardPen } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'pdf-form-filler',
  slug: 'pdf-form-filler',
  name: 'PDF Form Filler',
  shortDescription: 'Fill text fields, checkboxes, dropdowns and radio buttons in PDF forms, with live preview.',
  description:
    'Open a fillable PDF (AcroForm), fill in text fields, checkboxes, dropdowns, list boxes and radio groups with a live page preview, optionally flatten the form, and download the result. Everything happens in your browser.',
  category: 'pdf',
  keywords: ['acroform', 'fillable', 'form', 'fill pdf', 'checkbox', 'flatten', 'fields', 'application', 'tax form'],
  icon: ClipboardPen,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
