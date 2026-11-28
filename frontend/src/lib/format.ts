const numberFormatter = new Intl.NumberFormat('en-US');

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

/** Human-readable byte size, e.g. 1536 -> "1.5 KB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

const encoder = new TextEncoder();

/** Character, line, and UTF-8 byte counts for a text block. */
export function getTextStats(text: string): { chars: number; lines: number; bytes: number } {
  return {
    // Count code points, not UTF-16 units, so emoji count as one character.
    chars: [...text].length,
    lines: text.length === 0 ? 0 : text.split('\n').length,
    bytes: encoder.encode(text).length,
  };
}
