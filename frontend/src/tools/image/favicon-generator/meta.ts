import { lazy } from 'react';
import { AppWindow } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'favicon-generator',
  slug: 'favicon-generator',
  name: 'Favicon & App Icon Generator',
  shortDescription:
    'Generate favicon.ico, Apple/Android PNG icons, site.webmanifest, and HTML tags as a ZIP.',
  description:
    'Turn one square logo into a complete favicon bundle: binary multi-size favicon.ico (16×16 + 32×32), Apple Touch Icon (180×180), Android Chrome icons (192×192 & 512×512), site.webmanifest, and HTML <link> tags.',
  category: 'image',
  keywords: [
    'favicon',
    'ico',
    'apple-touch-icon',
    'webmanifest',
    'pwa icon',
    'app icon',
    'android-chrome',
    'manifest',
  ],
  icon: AppWindow,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
