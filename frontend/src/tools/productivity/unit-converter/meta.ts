import { lazy } from 'react';
import { Ruler } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'unit-converter',
  slug: 'unit-converter',
  name: 'Unit Converter',
  shortDescription: 'Convert Length, Mass, Temperature, SI/IEC Data Storage, Speed, Area, and Time cleanly.',
  description:
    'Live multi-category converter for Length, Weight/Mass, Temperature, Data Storage (both SI decimal KB/MB/GB/TB and IEC binary KiB/MiB/GiB/TiB), Speed, Area, and Time.',
  category: 'productivity',
  keywords: ['unit converter', 'length', 'weight', 'temperature', 'celsius', 'fahrenheit', 'mib', 'gib', 'area', 'speed'],
  icon: Ruler,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
