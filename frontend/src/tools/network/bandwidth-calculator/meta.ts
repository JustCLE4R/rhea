import { lazy } from 'react';
import { Gauge } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'bandwidth-calculator',
  slug: 'bandwidth-calculator',
  name: 'Bandwidth & Transfer Calculator',
  shortDescription:
    'Estimate file transfer duration across decimal/binary units, link speeds, and TCP/IP overhead.',
  description:
    'Calculate exact file transfer durations and effective throughput across SI decimal (MB, GB, TB) and IEC binary (MiB, GiB, TiB) sizes, Kbps/Mbps/Gbps or MB/s links, and protocol overhead.',
  category: 'network',
  keywords: [
    'bandwidth',
    'transfer time',
    'download speed',
    'upload time',
    'mbps to mb/s',
    'gbps',
    'gib vs gb',
    'throughput',
    'network calculator',
  ],
  icon: Gauge,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
