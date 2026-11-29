/**
 * Pure filtering, hydration, and lookup logic for HTTP Status Codes (`./http-status-codes.json`)
 * and the full IANA + de-facto MIME Types registry (`./mime-types.json`, lazy-loaded on demand).
 * No React, no DOM, never throws on user input.
 */
import rawHttpStatuses from './http-status-codes.json';

export type HttpStatusCategory = 'all' | '1xx' | '2xx' | '3xx' | '4xx' | '5xx';
export type HttpStatusScope = 'all' | 'official' | 'unofficial';

export interface HttpStatusEntry {
  code: number;
  phrase: string;
  category: Exclude<HttpStatusCategory, 'all'>;
  official: boolean;
  source: string;
  meaning: string;
  typicalCauses: string;
  cacheable: boolean;
  retryNote: string;
}

export type MimeGroupFilter =
  | 'all'
  | 'application'
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'font'
  | 'model'
  | 'message'
  | 'multipart'
  | 'haptics'
  | 'other';

export type MimeScopeFilter = 'all' | 'official' | 'unofficial';

interface RawMimeRecord {
  mime: string;
  official: boolean;
  source: string;
  extensions?: readonly string[];
  compressible?: boolean;
  charset?: string;
  deprecated?: string;
  description?: string;
}

export interface MimeTypeEntry {
  mime: string;
  group: Exclude<MimeGroupFilter, 'all'>;
  official: boolean;
  source: string;
  extensions: readonly string[];
  compressible?: boolean;
  charset?: string;
  deprecated?: string;
  description: string;
}

export interface MimeFilterOptions {
  group?: MimeGroupFilter;
  scope?: MimeScopeFilter;
  onlyWithExtensions?: boolean;
}

export const HTTP_STATUS_CODES = rawHttpStatuses as readonly HttpStatusEntry[];

/** Pre-verified summary counts so tab headers render exact totals before lazy chunk load. */
export const MIME_REGISTRY_COUNTS = {
  total: 2754,
  official: 2392,
  unofficial: 362,
  withExtensions: 1030,
} as const;

const KNOWN_MIME_GROUPS = new Set<Exclude<MimeGroupFilter, 'all'>>([
  'application',
  'text',
  'image',
  'audio',
  'video',
  'font',
  'model',
  'message',
  'multipart',
  'haptics',
]);

const SUFFIX_LABELS: Readonly<Record<string, string>> = {
  '+json': 'JSON-structured',
  '+ld+json': 'JSON-LD',
  '+seq+json': 'JSON Text Sequence',
  '+xml': 'XML-structured',
  '+wbxml': 'WAP Binary XML',
  '+cbor': 'CBOR binary',
  '+cbor-seq': 'CBOR sequence',
  '+zip': 'ZIP-packaged',
  '+gzip': 'Gzip-compressed',
  '+jwt': 'JWT-encoded',
  '+sd-jwt': 'Selective Disclosure JWT',
  '+cwt': 'CBOR Web Token',
  '+ber': 'ASN.1 BER',
  '+der': 'ASN.1 DER',
  '+protobuf': 'Protocol Buffers',
  '+yaml': 'YAML-structured',
  '+csv': 'CSV-structured',
  '+tlv': 'Type-Length-Value binary',
  '+fastinfoset': 'Fast Infoset binary XML',
  '+zstd': 'Zstandard-compressed',
};

function deriveMimeGroup(mime: string): Exclude<MimeGroupFilter, 'all'> {
  const prefix = mime.split('/')[0] ?? '';
  return KNOWN_MIME_GROUPS.has(prefix as Exclude<MimeGroupFilter, 'all'>)
    ? (prefix as Exclude<MimeGroupFilter, 'all'>)
    : 'other';
}

function synthesizeMimeDescription(record: RawMimeRecord, group: Exclude<MimeGroupFilter, 'all'>): string {
  if (record.description) return record.description;

  const slashIdx = record.mime.indexOf('/');
  const topLevel = slashIdx >= 0 ? record.mime.slice(0, slashIdx) : group;
  const subtype = slashIdx >= 0 ? record.mime.slice(slashIdx + 1) : record.mime;

  let suffixLabel = '';
  const plusIdx = subtype.indexOf('+');
  if (plusIdx >= 0) {
    const suffix = subtype.slice(plusIdx);
    suffixLabel = SUFFIX_LABELS[suffix] ?? `${suffix.slice(1).toUpperCase()}-structured`;
  }

  const baseSub = plusIdx >= 0 ? subtype.slice(0, plusIdx) : subtype;
  let treeDesc: string;
  if (baseSub.startsWith('vnd.')) {
    const vendor = baseSub.slice(4).split('.')[0] ?? 'vendor';
    treeDesc = `Vendor-tree ${topLevel} media type (${vendor})`;
  } else if (baseSub.startsWith('prs.')) {
    treeDesc = `Personal-tree ${topLevel} media type`;
  } else if (baseSub.startsWith('x-') || topLevel.startsWith('x-')) {
    treeDesc = `Unregistered x-tree ${topLevel} media type`;
  } else if (record.official) {
    treeDesc = `IANA standard-tree ${topLevel} media type`;
  } else {
    treeDesc = `${topLevel} media type`;
  }

  return suffixLabel ? `${suffixLabel} ${treeDesc.charAt(0).toLowerCase()}${treeDesc.slice(1)}.` : `${treeDesc}.`;
}

function hydrateMimeRecord(record: RawMimeRecord): MimeTypeEntry {
  const group = deriveMimeGroup(record.mime);
  return {
    mime: record.mime,
    group,
    official: record.official,
    source: record.source,
    extensions: record.extensions ?? [],
    ...(typeof record.compressible === 'boolean' ? { compressible: record.compressible } : {}),
    ...(record.charset ? { charset: record.charset } : {}),
    ...(record.deprecated ? { deprecated: record.deprecated } : {}),
    description: synthesizeMimeDescription(record, group),
  };
}

let cachedMimeEntries: readonly MimeTypeEntry[] | null = null;
let inflightMimeLoad: Promise<readonly MimeTypeEntry[]> | null = null;

export function getCachedMimeTypes(): readonly MimeTypeEntry[] | null {
  return cachedMimeEntries;
}

export async function loadMimeTypes(): Promise<readonly MimeTypeEntry[]> {
  if (cachedMimeEntries) return cachedMimeEntries;
  inflightMimeLoad ??= import('./mime-types.json').then((mod) => {
    const records = mod.default as unknown as readonly RawMimeRecord[];
    const hydrated = records.map(hydrateMimeRecord);
    cachedMimeEntries = hydrated;
    return hydrated;
  });
  return inflightMimeLoad;
}

export function filterHttpStatuses(
  query: string,
  category: HttpStatusCategory = 'all',
  scope: HttpStatusScope = 'all',
): HttpStatusEntry[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return HTTP_STATUS_CODES.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (scope === 'official' && !entry.official) return false;
    if (scope === 'unofficial' && entry.official) return false;
    if (terms.length === 0) return true;
    const kind = entry.official ? 'official iana standard' : 'unofficial vendor custom';
    const hay = `${entry.code} ${entry.phrase} ${entry.source} ${kind} ${entry.meaning} ${entry.typicalCauses} ${entry.retryNote}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

function scoreMimeMatch(entry: MimeTypeEntry, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 0;
  const qDot = q.startsWith('.') ? q : `.${q}`;
  const qBare = q.startsWith('.') ? q.slice(1) : q;
  const subtype = entry.mime.split('/')[1] ?? '';

  if (entry.mime === q || entry.extensions.includes(qDot)) return 0;
  if (subtype === qBare) return 1;
  if (entry.extensions.some((ext) => ext.slice(1).startsWith(qBare))) return 2;
  if (entry.mime.startsWith(q) || subtype.startsWith(qBare)) return 3;
  if (entry.extensions.length > 0) return 4;
  return 5;
}

export function filterMimeTypes(
  entries: readonly MimeTypeEntry[],
  query: string,
  options: MimeFilterOptions = {},
): MimeTypeEntry[] {
  const { group = 'all', scope = 'all', onlyWithExtensions = false } = options;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const matched = entries.filter((entry) => {
    if (group !== 'all' && entry.group !== group) return false;
    if (scope === 'official' && !entry.official) return false;
    if (scope === 'unofficial' && entry.official) return false;
    if (onlyWithExtensions && entry.extensions.length === 0) return false;
    if (terms.length === 0) return true;

    const extJoined = entry.extensions.map((e) => `${e} ${e.slice(1)}`).join(' ');
    const kind = entry.official ? 'official iana' : 'unofficial apache nginx defacto';
    const extra = `${entry.charset ?? ''} ${entry.deprecated ?? ''} ${entry.compressible ? 'compressible' : ''}`;
    const hay = `${entry.mime} ${extJoined} ${entry.group} ${entry.source} ${kind} ${extra} ${entry.description}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });

  if (terms.length === 0) return matched;
  return matched.sort(
    (a, b) => scoreMimeMatch(a, query) - scoreMimeMatch(b, query) || a.mime.localeCompare(b.mime),
  );
}
