import { lazy } from 'react';
import { FileImage } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-to-pdf',
  slug: 'image-to-pdf',
  name: 'Image to PDF Converter',
  shortDescription: 'Convert and combine multiple PNG or JPEG images into a multi-page PDF locally.',
  description:
    'Drop PNG and JPEG images, arrange their page order, choose A4, US Letter, or Fit-to-Image sizing with portrait/landscape orientation and margins, and export a clean multi-page PDF locally.',
  category: 'pdf',
  keywords: ['jpg', 'jpeg', 'png', 'photos', 'scan', 'combine', 'convert', 'document'],
  icon: FileImage,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
