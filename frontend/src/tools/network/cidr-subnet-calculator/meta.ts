import { lazy } from 'react';
import { Network } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'cidr-subnet-calculator',
  slug: 'cidr-subnet-calculator',
  name: 'IPv4 / CIDR Subnet Calculator',
  shortDescription:
    'Calculate IPv4 network/broadcast ranges, usable hosts, masks, binary bits, and subnet splits.',
  description:
    'Compute IPv4 CIDR network and broadcast addresses, first/last usable hosts (including /31 RFC 3021 and /32), netmask, wildcard mask, RFC 1918 scope, binary bits, and capped subnet splits.',
  category: 'network',
  keywords: [
    'cidr',
    'subnet',
    'ipv4',
    'netmask',
    'wildcard mask',
    'broadcast',
    'ip range',
    'vlsm',
    'rfc 1918',
    'subnet splitter',
  ],
  icon: Network,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
