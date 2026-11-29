/**
 * Pure file transfer time & effective throughput calculator supporting both SI decimal
 * (1000-based) and IEC binary (1024-based) file units plus protocol overhead.
 * No React, no DOM, never throws on user input.
 */

export type FileSizeUnit = 'B' | 'KB' | 'MB' | 'GB' | 'TB' | 'KiB' | 'MiB' | 'GiB' | 'TiB';
export type BandwidthUnit = 'Kbps' | 'Mbps' | 'Gbps' | 'KB/s' | 'MB/s' | 'GB/s';

export const FILE_SIZE_MULTIPLIERS: Record<FileSizeUnit, number> = {
  B: 1,
  KB: 1e3,
  MB: 1e6,
  GB: 1e9,
  TB: 1e12,
  KiB: 1024,
  MiB: 1024 ** 2,
  GiB: 1024 ** 3,
  TiB: 1024 ** 4,
};

export const SPEED_BPS_MULTIPLIERS: Record<BandwidthUnit, number> = {
  Kbps: 1e3,
  Mbps: 1e6,
  Gbps: 1e9,
  'KB/s': 8e3,
  'MB/s': 8e6,
  'GB/s': 8e9,
};

export interface ReferenceLinkRow {
  label: string;
  mbps: number;
  effectiveMBps: string;
  durationFormatted: string;
}

export interface BandwidthCalculation {
  totalBytes: number;
  totalBits: number;
  rawBitsPerSec: number;
  effectiveBitsPerSec: number;
  effectiveMegabitsPerSec: number;
  effectiveMegabytesPerSec: number;
  effectiveMebibytesPerSec: number;
  seconds: number;
  durationFormatted: string;
  summaryText: string;
  comparisonRows: ReferenceLinkRow[];
}

export interface BandwidthResult {
  data: BandwidthCalculation | null;
  error: string | null;
}

const REFERENCE_SPEEDS: readonly { label: string; bps: number; mbps: number }[] = [
  { label: '10 Mbps (ADSL / 4G)', bps: 10e6, mbps: 10 },
  { label: '100 Mbps (Fast Ethernet)', bps: 100e6, mbps: 100 },
  { label: '1 Gbps (Gigabit Fiber/LAN)', bps: 1e9, mbps: 1000 },
  { label: '2.5 Gbps (2.5GbE)', bps: 2.5e9, mbps: 2500 },
  { label: '10 Gbps (10GbE / Datacenter)', bps: 10e9, mbps: 10000 },
];

export function formatDurationExact(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds === 0) return '0 s';
  if (seconds < 0.001) return '< 1 ms';
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 60) return `${Number(seconds.toFixed(2))} s`;

  const totalWholeSeconds = Math.floor(seconds);
  const days = Math.floor(totalWholeSeconds / 86_400);
  const hours = Math.floor((totalWholeSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalWholeSeconds % 3600) / 60);
  const remSeconds = Number((seconds - (days * 86_400 + hours * 3600 + minutes * 60)).toFixed(1));

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (remSeconds > 0 || parts.length === 0) {
    parts.push(`${days > 0 ? Math.round(remSeconds) : remSeconds}s`);
  }
  return parts.join(' ');
}

export function calculateTransferTime(
  fileSize: number,
  sizeUnit: FileSizeUnit,
  speed: number,
  speedUnit: BandwidthUnit,
  overheadPercent = 5,
): BandwidthResult {
  if (!Number.isFinite(fileSize) || fileSize < 0) {
    return { data: null, error: 'Enter a non-negative file size.' };
  }
  if (!Number.isFinite(speed) || speed <= 0) {
    return { data: null, error: 'Link speed must be greater than 0.' };
  }
  if (!Number.isFinite(overheadPercent) || overheadPercent < 0 || overheadPercent > 90) {
    return { data: null, error: 'Protocol overhead must be between 0% and 90%.' };
  }

  const totalBytes = fileSize * FILE_SIZE_MULTIPLIERS[sizeUnit];
  const totalBits = totalBytes * 8;
  const rawBitsPerSec = speed * SPEED_BPS_MULTIPLIERS[speedUnit];
  const efficiency = 1 - overheadPercent / 100;
  const effectiveBitsPerSec = rawBitsPerSec * efficiency;
  const effectiveBytesPerSec = effectiveBitsPerSec / 8;

  const seconds = totalBits / effectiveBitsPerSec;
  const durationFormatted = formatDurationExact(seconds);

  const comparisonRows: ReferenceLinkRow[] = REFERENCE_SPEEDS.map((ref) => {
    const effBps = ref.bps * efficiency;
    const effMBps = effBps / 8 / 1e6;
    return {
      label: ref.label,
      mbps: ref.mbps,
      effectiveMBps: `${Number(effMBps.toFixed(2))} MB/s`,
      durationFormatted: formatDurationExact(totalBits / effBps),
    };
  });

  return {
    data: {
      totalBytes,
      totalBits,
      rawBitsPerSec,
      effectiveBitsPerSec,
      effectiveMegabitsPerSec: Number((effectiveBitsPerSec / 1e6).toFixed(2)),
      effectiveMegabytesPerSec: Number((effectiveBytesPerSec / 1e6).toFixed(2)),
      effectiveMebibytesPerSec: Number((effectiveBytesPerSec / 1024 ** 2).toFixed(2)),
      seconds,
      durationFormatted,
      summaryText: `${fileSize} ${sizeUnit} @ ${speed} ${speedUnit} (${overheadPercent}% overhead) = ${durationFormatted} (~${Number((effectiveBytesPerSec / 1e6).toFixed(2))} MB/s)`,
      comparisonRows,
    },
    error: null,
  };
}
