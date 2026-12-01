import { lazy } from 'react';
import { Signature } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'pdf-signature',
  slug: 'pdf-signature',
  name: 'PDF Signature',
  shortDescription: 'Draw, type or upload a signature and place it on PDF pages (visual signature, not a digital certificate).',
  description:
    'Draw your signature, type it in a script style, or upload an image (with background removal), then drag it into place on one, several or all pages and download the signed PDF. This adds a visual signature image — not a cryptographic digital signature. Runs entirely in your browser.',
  category: 'pdf',
  keywords: ['sign', 'e-sign', 'esignature', 'signature', 'autograph', 'stamp', 'initials', 'sign pdf', 'docusign'],
  icon: Signature,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
