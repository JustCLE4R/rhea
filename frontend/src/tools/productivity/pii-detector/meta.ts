import { lazy } from 'react';
import { ScanEye } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'pii-detector',
  slug: 'pii-detector',
  name: 'PII Detector & Redactor',
  shortDescription: 'Find and redact emails, phones, card numbers, IBANs, national IDs and IPs in text — locally.',
  description:
    'Detect personal data in text — emails, phone numbers, payment cards (Luhn-checked), IBANs (mod-97), US SSNs, Indonesian NIKs, UK NI numbers and IP addresses — highlight it, and redact it with labels, masks or partial masking. Nothing leaves your browser.',
  category: 'productivity',
  keywords: ['pii', 'redact', 'anonymize', 'gdpr', 'privacy', 'mask', 'credit card', 'email', 'phone', 'iban', 'sanitize'],
  icon: ScanEye,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
