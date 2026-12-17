import { isIP } from 'node:net';
import { domainToUnicode } from 'node:url';
import { isHtmlType } from './preview-html';

/**
 * Pure warning rules for the preview page (Batch 4.8, design §4): a function of the destination URL
 * and what the fetch found. No I/O, so every row of the table is unit-tested.
 */

/** Hosts that are themselves link shorteners (the destination of a short link should not be one). */
export const KNOWN_SHORTENER_HOSTS: readonly string[] = [
  'bit.ly',
  't.co',
  'tinyurl.com',
  'is.gd',
  'ow.ly',
  's.id',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'rebrand.ly',
];

/** File extensions at the end of the final path that suggest an installer, script or archive. */
export const RISKY_EXTENSIONS: readonly string[] = ['.exe', '.msi', '.apk', '.dmg', '.bat', '.cmd', '.scr', '.js', '.vbs', '.jar', '.zip', '.rar', '.7z', '.iso'];

/** Content types that are downloads whatever the page says. */
const DOWNLOAD_TYPES: readonly string[] = [
  'application/octet-stream',
  'application/vnd.android.package-archive',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-dosexec',
  'application/x-apple-diskimage',
  'application/x-iso9660-image',
  'application/java-archive',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/x-7z-compressed',
  'application/gzip',
  'application/x-tar',
  'application/x-bzip2',
  'application/x-msi',
];

export type WarningCode =
  | 'blocked'
  | 'not-encrypted'
  | 'raw-ip'
  | 'international-domain'
  | 'mixed-script-domain'
  | 'goes-elsewhere'
  | 'other-shortener'
  | 'download'
  | 'not-a-page'
  | 'unchecked';

export type WarningSeverity = 'info' | 'warning' | 'danger';

export interface PreviewWarning {
  code: WarningCode;
  severity: WarningSeverity;
  text: string;
}

/** What the visit-time fetch found. */
export type FetchOutcome =
  | { kind: 'ok'; finalUrl: string; contentType: string | null; contentDisposition: string | null }
  | { kind: 'failed'; reason: 'timeout' | 'network' | 'http' | 'too-large' | 'redirects'; status: number | null; finalUrl: string | null }
  | { kind: 'blocked'; message: string }
  | { kind: 'disabled' };

export const BLOCKED_MESSAGE = 'This link now points to a private or local network address. It is blocked to keep your own network safe, so it cannot be opened from here.';

// --- hosts ---------------------------------------------------------------------------------------

const SCRIPT_SETS: readonly { name: string; test: RegExp }[] = [
  { name: 'Latin', test: /\p{Script=Latin}/u },
  { name: 'Cyrillic', test: /\p{Script=Cyrillic}/u },
  { name: 'Greek', test: /\p{Script=Greek}/u },
];

export interface HostInfo {
  /** Lowercase ASCII host (punycode for international names), without brackets. */
  ascii: string;
  /** The Unicode form of the host (equal to `ascii` when the name has no `xn--` labels). */
  unicode: string;
  isIdn: boolean;
  /** One label mixes letters of different scripts (Latin with Cyrillic or Greek). */
  mixedScript: boolean;
  isIp: boolean;
}

export function describeHost(hostname: string): HostInfo {
  const ascii = hostname.toLowerCase().replace(/^\[|\]$/gu, '').replace(/\.$/u, '');
  const isIp = isIP(ascii) !== 0;
  const isIdn = !isIp && ascii.split('.').some((label) => label.startsWith('xn--'));
  const unicode = isIdn ? domainToUnicode(ascii) || ascii : ascii;
  const mixedScript =
    isIdn &&
    unicode.split('.').some((label) => SCRIPT_SETS.filter((set) => set.test.test(label)).length > 1);
  return { ascii, unicode, isIdn, mixedScript, isIp };
}

export function isKnownShortener(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  return KNOWN_SHORTENER_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));
}

const withoutWww = (host: string) => host.replace(/^www\./u, '');

function parse(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

// --- download detection ----------------------------------------------------------------------------

function mimeOf(contentType: string | null): string {
  return (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export function hasRiskyExtension(url: URL): boolean {
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the raw path
  }
  const lower = path.toLowerCase();
  return RISKY_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isAttachment(contentDisposition: string | null): boolean {
  return /^\s*attachment\b/iu.test(contentDisposition ?? '');
}

/** The kind of resource the fetch found. */
export function classifyResource(outcome: Extract<FetchOutcome, { kind: 'ok' }>): 'page' | 'download' | 'other' {
  const finalUrl = parse(outcome.finalUrl);
  if (isAttachment(outcome.contentDisposition)) return 'download';
  if (DOWNLOAD_TYPES.includes(mimeOf(outcome.contentType))) return 'download';
  if (finalUrl && hasRiskyExtension(finalUrl)) return 'download';
  if (outcome.contentType === null || isHtmlType(outcome.contentType)) return 'page';
  return 'other';
}

// --- the table -------------------------------------------------------------------------------------

function hostWarnings(info: HostInfo, which: 'destination' | 'final'): PreviewWarning[] {
  const out: PreviewWarning[] = [];
  const where = which === 'destination' ? 'The address' : 'The page it leads to';
  if (info.isIp) {
    out.push({ code: 'raw-ip', severity: 'warning', text: `${where} is a number (${info.ascii}) instead of a website name. That is unusual for a normal site.` });
  }
  if (info.isIdn) {
    out.push({
      code: info.mixedScript ? 'mixed-script-domain' : 'international-domain',
      severity: info.mixedScript ? 'danger' : 'warning',
      text: info.mixedScript
        ? `${where} has a domain name that mixes letters from different alphabets (shown as ${info.unicode}, technical form ${info.ascii}). Attackers use this to imitate another site.`
        : `${where} has a domain name with international characters: ${info.unicode} (technical form ${info.ascii}).`,
    });
  }
  return out;
}

/** Warnings for a destination URL and the fetch outcome, most serious first. Never throws on odd input. */
export function computeWarnings(targetUrl: string, outcome: FetchOutcome): PreviewWarning[] {
  const warnings: PreviewWarning[] = [];
  const target = parse(targetUrl);

  if (outcome.kind === 'blocked') {
    return [{ code: 'blocked', severity: 'danger', text: outcome.message }];
  }

  const finalUrl = outcome.kind === 'ok' ? parse(outcome.finalUrl) : outcome.kind === 'failed' ? parse(outcome.finalUrl) : null;
  const targetHost = target ? describeHost(target.hostname) : null;
  const finalHost = finalUrl ? describeHost(finalUrl.hostname) : null;
  const differentHost = targetHost !== null && finalHost !== null && withoutWww(targetHost.ascii) !== withoutWww(finalHost.ascii);

  if (target?.protocol === 'http:') {
    warnings.push({ code: 'not-encrypted', severity: 'warning', text: 'This address is not encrypted (http). Others on the network could read or change what you see.' });
  } else if (finalUrl?.protocol === 'http:') {
    warnings.push({ code: 'not-encrypted', severity: 'warning', text: 'The page it leads to is not encrypted (http). Others on the network could read or change what you see.' });
  }

  if (targetHost) warnings.push(...hostWarnings(targetHost, 'destination'));
  if (finalHost && differentHost) warnings.push(...hostWarnings(finalHost, 'final'));

  if (differentHost && finalHost) {
    warnings.push({ code: 'goes-elsewhere', severity: 'warning', text: `This link sends you on to a different site: ${finalHost.unicode}.` });
  }

  if (targetHost && isKnownShortener(targetHost.ascii)) {
    warnings.push({ code: 'other-shortener', severity: 'warning', text: `The destination is another link shortener (${targetHost.ascii}), so you cannot tell where it finally leads.` });
  } else if (finalHost && differentHost && isKnownShortener(finalHost.ascii)) {
    warnings.push({ code: 'other-shortener', severity: 'warning', text: `It ends at another link shortener (${finalHost.ascii}), so you cannot tell where it finally leads.` });
  }

  if (outcome.kind === 'ok') {
    const kind = classifyResource(outcome);
    if (kind === 'download') {
      warnings.push({ code: 'download', severity: 'danger', text: 'This link downloads a file instead of opening a web page. Only continue if you expect a file from this site.' });
    } else if (kind === 'other') {
      const type = mimeOf(outcome.contentType) || 'unknown type';
      warnings.push({ code: 'not-a-page', severity: 'info', text: `This link opens a file of type ${type}, not a web page.` });
    }
  } else if (outcome.kind === 'failed') {
    warnings.push({ code: 'unchecked', severity: 'info', text: `We could not check this page: ${failureText(outcome)}. You can still continue.` });
  } else {
    warnings.push({ code: 'unchecked', severity: 'info', text: 'We did not check this page (previews of destinations are switched off on this server). Only the address is shown.' });
  }

  return warnings;
}

function failureText(outcome: Extract<FetchOutcome, { kind: 'failed' }>): string {
  switch (outcome.reason) {
    case 'timeout':
      return 'it did not answer in time';
    case 'http':
      return `the site answered with status ${outcome.status ?? 'an error'}`;
    case 'too-large':
      return 'the answer was too large';
    case 'redirects':
      return 'it redirects too many times';
    default:
      return 'the site could not be reached';
  }
}
