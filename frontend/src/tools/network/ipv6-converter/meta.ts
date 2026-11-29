import { lazy } from 'react';
import { Globe } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'ipv6-converter',
  slug: 'ipv6-converter',
  name: 'IPv6 Address Compressor & Expander',
  shortDescription:
    'Validate, expand to 32 hex digits, and RFC 5952-compress IPv6 addresses with BigInt subnet ranges.',
  description:
    'Convert IPv6 addresses and prefixes between full 32-hex-digit expanded form and strict RFC 5952 compressed form, detect IPv4-mapped addresses and scopes, and compute 128-bit BigInt subnet ranges.',
  category: 'network',
  keywords: [
    'ipv6',
    'compress ipv6',
    'expand ipv6',
    'rfc 5952',
    'ipv6 cidr',
    'ipv6 subnet',
    'ula',
    'link-local',
    'ipv4-mapped',
  ],
  icon: Globe,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
