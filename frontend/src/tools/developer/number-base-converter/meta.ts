import { lazy } from 'react';
import { Hash } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'number-base-converter',
  slug: 'number-base-converter',
  name: 'Number Base Converter',
  shortDescription: 'Live Binary, Octal, Decimal, and Hexadecimal converter using arbitrary-precision BigInt.',
  description:
    'Convert integers of any size between Binary (base 2), Octal (base 8), Decimal (base 10), and Hexadecimal (base 16) in real time with BigInt — no 53-bit precision loss. Supports negative integers, digit grouping, and 0b/0o/0x prefixes.',
  category: 'developer',
  keywords: [
    'binary',
    'octal',
    'decimal',
    'hex',
    'hexadecimal',
    'radix',
    'base converter',
    'bigint',
    '64-bit',
    'uint64',
  ],
  icon: Hash,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
