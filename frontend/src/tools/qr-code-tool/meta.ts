import { lazy } from 'react';
import { QrCode } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'qr-code-tool',
  slug: 'qr-code-tool',
  name: 'QR Code Generator & Scanner',
  shortDescription: 'Generate downloadable SVG/PNG QR codes for URLs, Wi-Fi, and vCards, or scan images.',
  description:
    'Create customizable SVG and PNG QR codes for URLs, text, Wi-Fi credentials, and vCard contacts with error correction and color controls, or decode QR codes locally from dropped images.',
  category: 'generators',
  keywords: [
    'qr',
    'qrcode',
    'qr code',
    'barcode',
    'wifi qr',
    'vcard',
    'scan qr',
    'decode qr',
  ],
  icon: QrCode,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
