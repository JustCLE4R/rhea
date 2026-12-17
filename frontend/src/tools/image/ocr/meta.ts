import { lazy } from 'react';
import { ScanText } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'ocr',
  slug: 'ocr',
  name: 'OCR (Image & PDF to Text)',
  shortDescription: 'Read text and code from images, screenshots and PDFs. English and Indonesian, fully offline.',
  description:
    'Extract text from a photo, screenshot, scan or PDF without uploading anything. A Code mode keeps indentation and line breaks for screenshots of scripts. The OCR engine and language data load from this site only.',
  category: 'image',
  keywords: [
    'ocr',
    'image to text',
    'pdf to text',
    'extract text',
    'scan',
    'screenshot to code',
    'text recognition',
    'tesseract',
    'indonesian',
    'copy text from image',
  ],
  icon: ScanText,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
