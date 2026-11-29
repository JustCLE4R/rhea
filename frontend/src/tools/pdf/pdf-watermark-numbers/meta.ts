import { lazy } from 'react';
import { Stamp } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-watermark-numbers',
  slug: 'pdf-watermark-numbers',
  name: 'PDF Watermark & Page Numbers',
  shortDescription: 'Stamp custom diagonal/centered text watermarks and page numbers onto every PDF page.',
  description:
    'Overlay diagonal or centered text watermarks (custom opacity, font size, angle, and color) and/or formatted page numbers across all pages of a PDF locally.',
  category: 'pdf',
  keywords: ['watermark', 'stamp', 'page numbers', 'footer', 'header', 'confidential', 'draft', 'pagination'],
  icon: Stamp,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
