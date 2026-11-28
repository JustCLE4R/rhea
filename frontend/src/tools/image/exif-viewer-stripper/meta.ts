import { lazy } from 'react';
import { Camera } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'exif-viewer-stripper',
  slug: 'exif-viewer-stripper',
  name: 'EXIF Viewer & Stripper',
  shortDescription:
    'Inspect camera, exposure, and GPS EXIF metadata locally — and strip all metadata in one click.',
  description:
    'View embedded EXIF, XMP, IPTC, camera, lens, exposure, and GPS coordinates inside photos without uploading anything, and download a clean metadata-free copy re-encoded via Canvas.',
  category: 'image',
  keywords: [
    'exif',
    'metadata',
    'gps',
    'location',
    'privacy',
    'strip exif',
    'remove metadata',
    'camera',
    'iptc',
    'xmp',
  ],
  icon: Camera,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
