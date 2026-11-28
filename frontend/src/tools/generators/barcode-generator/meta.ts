import { lazy } from 'react';
import { Barcode } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'barcode-generator',
  slug: 'barcode-generator',
  name: 'Barcode Generator',
  shortDescription: 'Generate downloadable SVG and PNG barcodes in Code128, EAN-13, UPC, Code39, and ITF.',
  description:
    'Create crisp vector SVG and PNG 1D barcodes for Code128, EAN-13, UPC-A, Code39, and ITF with format-specific validation, adjustable bar width and height, and human-readable label controls.',
  category: 'generators',
  keywords: [
    'barcode',
    'code128',
    'ean13',
    'ean-13',
    'upc',
    'code39',
    'itf',
    'sku',
    'gtin',
  ],
  icon: Barcode,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
