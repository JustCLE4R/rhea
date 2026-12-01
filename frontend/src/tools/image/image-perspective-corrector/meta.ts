import { lazy } from 'react';
import { Scan } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'image-perspective-corrector',
  slug: 'image-perspective-corrector',
  name: 'Image Perspective Corrector',
  shortDescription: 'Flatten photos of documents, whiteboards and screens by dragging four corners (keystone fix).',
  description:
    'Straighten angled photos: drag four corner handles onto the edges of a document, whiteboard, screen or sign, pick an output shape (auto, A4, Letter, card…), and get a flat, rectangular image as PNG or JPEG. Runs entirely in your browser.',
  category: 'image',
  keywords: ['perspective', 'keystone', 'deskew', 'scan', 'document scanner', 'warp', 'rectify', 'whiteboard', 'flatten', 'homography'],
  icon: Scan,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
