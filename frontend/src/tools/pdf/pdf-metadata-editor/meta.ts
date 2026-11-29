import { lazy } from 'react';
import { FileCog } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-metadata-editor',
  slug: 'pdf-metadata-editor',
  name: 'PDF Metadata Viewer & Editor',
  shortDescription: 'Inspect, edit, or strip Title, Author, Subject, Keywords, Creator, and Producer locally.',
  description:
    'View and modify embedded PDF document properties, inspect the raw metadata JSON, or strip all identifying metadata and XMP packets in one click — 100% locally in your browser.',
  category: 'pdf',
  keywords: ['metadata', 'properties', 'author', 'title', 'keywords', 'strip', 'sanitize', 'xmp'],
  icon: FileCog,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
