import { lazy } from 'react';
import { Images } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-to-image',
  slug: 'pdf-to-image',
  name: 'PDF to Image Converter',
  shortDescription: 'Render PDF pages to crisp PNG or JPEG images locally and download individually or as ZIP.',
  description:
    'Rasterize selected PDF pages to PNG or JPEG at 1x, 1.5x, or 2x scale using a bundled local PDF.js worker — zero external network requests and zero file uploads.',
  category: 'pdf',
  keywords: ['pdf to png', 'pdf to jpg', 'rasterize', 'export', 'pages', 'screenshots', 'zip'],
  icon: Images,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
