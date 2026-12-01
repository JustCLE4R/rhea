/** Pure raw-HTTP-response parser and analyzers for the API Response Viewer (no DOM). */

export interface HttpHeader {
  name: string;
  value: string;
}

export interface ParsedResponse {
  httpVersion: string;
  status: number;
  statusText: string;
  headers: HttpHeader[];
  /** Body after transfer decoding (chunked), as text. */
  body: string;
}

export interface ResponseParseResult {
  /** Every response in the paste, in order (e.g. `100 Continue`, redirects, final). */
  chain: ParsedResponse[];
  final: ParsedResponse | null;
  errors: string[];
  warnings: string[];
}

export type BodyLanguage = 'json' | 'xml' | 'html' | 'javascript' | 'css' | 'plain';

export const MAX_INPUT_LENGTH = 5_000_000;

const STATUS_LINE = /^(HTTP\/\d(?:\.\d)?)\s+(\d{3})(?:\s+(.*))?$/i;

export const STATUS_TEXTS: Readonly<Record<number, string>> = {
  100: 'Continue',
  101: 'Switching Protocols',
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No Content',
  206: 'Partial Content',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  410: 'Gone',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

export function getHeader(headers: readonly HttpHeader[], name: string): string | null {
  const lower = name.toLowerCase();
  return headers.find((h) => h.name.toLowerCase() === lower)?.value ?? null;
}

export function getHeaders(headers: readonly HttpHeader[], name: string): string[] {
  const lower = name.toLowerCase();
  return headers.filter((h) => h.name.toLowerCase() === lower).map((h) => h.value);
}

/** Decodes an HTTP/1.1 chunked body. Returns null when the framing is malformed. */
export function decodeChunked(body: string): string | null {
  let out = '';
  let rest = body;
  for (let guard = 0; guard < 100_000; guard += 1) {
    const lineEnd = rest.search(/\r?\n/);
    if (lineEnd === -1) return null;
    const sizeLine = rest.slice(0, lineEnd).split(';')[0]?.trim() ?? '';
    if (!/^[0-9a-fA-F]+$/.test(sizeLine)) return null;
    const size = Number.parseInt(sizeLine, 16);
    const afterSize = rest.slice(lineEnd + (rest[lineEnd] === '\r' ? 2 : 1));
    if (size === 0) return out;
    // Sizes count bytes; pasted text is characters. Take bytes via UTF-8 round-trip.
    const encoded = new TextEncoder().encode(afterSize);
    if (encoded.length < size) return null;
    const chunk = new TextDecoder().decode(encoded.slice(0, size));
    out += chunk;
    rest = afterSize.slice(chunk.length).replace(/^\r?\n/, '');
  }
  return null;
}

function splitHeadBody(text: string): { head: string; body: string; hasBody: boolean } {
  const match = /\r?\n\r?\n/.exec(text);
  if (!match) return { head: text, body: '', hasBody: false };
  return { head: text.slice(0, match.index), body: text.slice(match.index + match[0].length), hasBody: true };
}

export function parseRawResponse(raw: string): ResponseParseResult {
  const result: ResponseParseResult = { chain: [], final: null, errors: [], warnings: [] };
  if (raw.trim() === '') return result;
  if (raw.length > MAX_INPUT_LENGTH) {
    result.errors.push('The pasted response is larger than 5 MB.');
    return result;
  }

  let remaining = raw.replace(/^\uFEFF/, '').replace(/^\s+/, '');
  for (let index = 0; index < 20 && remaining !== ''; index += 1) {
    const { head, body, hasBody } = splitHeadBody(remaining);
    const lines = head.split(/\r?\n/);
    const statusMatch = STATUS_LINE.exec(lines[0]?.trim() ?? '');
    if (!statusMatch) {
      if (result.chain.length === 0) {
        result.errors.push('The first line must be an HTTP status line, e.g. "HTTP/1.1 200 OK". Copy the response with headers (curl -i, browser DevTools "Copy response headers" + body).');
        return result;
      }
      break;
    }
    const status = Number(statusMatch[2]);
    const headers: HttpHeader[] = [];
    for (const line of lines.slice(1)) {
      if (/^[ \t]/.test(line) && headers.length > 0) {
        const last = headers[headers.length - 1];
        if (last) last.value = `${last.value} ${line.trim()}`; // obsolete line folding
        continue;
      }
      if (line.trim() === '') continue;
      const colon = line.indexOf(':');
      if (colon <= 0) {
        result.warnings.push(`Ignored a malformed header line: "${line.slice(0, 80)}"`);
        continue;
      }
      headers.push({ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() });
    }
    const response: ParsedResponse = {
      httpVersion: (statusMatch[1] ?? 'HTTP/1.1').toUpperCase(),
      status,
      statusText: statusMatch[3]?.trim() || STATUS_TEXTS[status] || '',
      headers,
      body: '',
    };
    result.chain.push(response);

    // Another response follows (100 Continue, or `curl -i -L` redirect chains).
    const nextIsResponse = hasBody && STATUS_LINE.test(body.split(/\r?\n/, 1)[0]?.trim() ?? '');
    if (nextIsResponse && (status < 200 || (status >= 300 && status < 400) || body.trimStart().startsWith('HTTP/'))) {
      remaining = body.replace(/^\s+/, '');
      continue;
    }
    response.body = body;
    break;
  }

  const final = result.chain.at(-1) ?? null;
  result.final = final;
  if (!final) return result;

  const transferEncoding = getHeader(final.headers, 'transfer-encoding')?.toLowerCase() ?? '';
  if (transferEncoding.includes('chunked') && final.body !== '') {
    const decoded = decodeChunked(final.body);
    if (decoded === null) result.warnings.push('Transfer-Encoding is chunked, but the body is not valid chunked framing; showing it as-is.');
    else final.body = decoded;
  }

  const contentEncoding = getHeader(final.headers, 'content-encoding')?.toLowerCase() ?? '';
  if (contentEncoding && contentEncoding !== 'identity') {
    result.warnings.push(`The body is ${contentEncoding}-encoded; pasted compressed bytes cannot be decoded. Copy the decoded body (curl --compressed / DevTools "Response").`);
  }

  const contentLength = getHeader(final.headers, 'content-length');
  if (contentLength !== null && !transferEncoding.includes('chunked') && !contentEncoding) {
    const declared = Number(contentLength);
    const actual = new TextEncoder().encode(final.body).length;
    const actualCrLf = new TextEncoder().encode(final.body.replace(/\r?\n/g, '\r\n')).length;
    if (Number.isFinite(declared) && declared !== actual && declared !== actualCrLf && final.body !== '') {
      result.warnings.push(`Content-Length says ${declared} bytes but the pasted body is ${actual} bytes (it may be truncated or re-encoded).`);
    }
  }
  if ((final.status === 204 || final.status === 304) && final.body.trim() !== '') {
    result.warnings.push(`A ${final.status} response must not have a body.`);
  }
  return result;
}

export function detectBodyLanguage(contentType: string | null, body: string): BodyLanguage {
  const type = (contentType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  if (type === 'application/json' || type.endsWith('+json')) return 'json';
  if (type === 'text/html' || type === 'application/xhtml+xml') return 'html';
  if (type.endsWith('/xml') || type.endsWith('+xml')) return 'xml';
  if (type.includes('javascript')) return 'javascript';
  if (type === 'text/css') return 'css';
  const start = body.trimStart().slice(0, 100).toLowerCase();
  if (start.startsWith('{') || start.startsWith('[')) {
    try {
      JSON.parse(body);
      return 'json';
    } catch {
      /* fall through */
    }
  }
  if (start.startsWith('<!doctype html') || start.startsWith('<html')) return 'html';
  if (start.startsWith('<?xml') || /^<[a-z_][\w:-]*[\s>]/.test(start)) return 'xml';
  return 'plain';
}

export interface JsonBody {
  value: unknown;
  pretty: string;
  error: string | null;
}

export function parseJsonBody(body: string): JsonBody {
  if (body.trim() === '') return { value: null, pretty: '', error: null };
  try {
    const value: unknown = JSON.parse(body);
    return { value, pretty: JSON.stringify(value, null, 2), error: null };
  } catch (e) {
    return { value: null, pretty: body, error: e instanceof Error ? e.message : 'Invalid JSON' };
  }
}

// -------------------------------------------------------------------------------------------------
// Header insights
// -------------------------------------------------------------------------------------------------

export interface CookieInfo {
  name: string;
  attributes: string[];
  issues: string[];
}

export function analyzeCookies(headers: readonly HttpHeader[]): CookieInfo[] {
  return getHeaders(headers, 'set-cookie').map((raw) => {
    const [pair = '', ...attrs] = raw.split(';').map((p) => p.trim());
    const name = pair.split('=')[0] ?? '';
    const lower = attrs.map((a) => a.toLowerCase());
    const issues: string[] = [];
    if (!lower.includes('httponly')) issues.push('Missing HttpOnly (readable by page scripts).');
    if (!lower.includes('secure')) issues.push('Missing Secure (can be sent over plain HTTP).');
    const sameSite = lower.find((a) => a.startsWith('samesite='));
    if (!sameSite) issues.push('No SameSite attribute (browsers default to Lax).');
    else if (sameSite === 'samesite=none' && !lower.includes('secure')) issues.push('SameSite=None requires Secure.');
    return { name, attributes: attrs, issues };
  });
}

export interface SecurityHeaderCheck {
  header: string;
  present: boolean;
  value: string | null;
  advice: string;
}

export function checkSecurityHeaders(headers: readonly HttpHeader[]): SecurityHeaderCheck[] {
  const csp = getHeader(headers, 'content-security-policy');
  const checks: [string, string][] = [
    ['strict-transport-security', 'Forces HTTPS on future visits (HSTS).'],
    ['content-security-policy', 'Restricts where scripts, styles and frames may load from.'],
    ['x-content-type-options', 'Should be "nosniff" to stop MIME sniffing.'],
    ['referrer-policy', 'Controls how much of the URL leaks in the Referer header.'],
  ];
  const result = checks.map(([header, advice]) => {
    const value = getHeader(headers, header);
    return { header, present: value !== null, value, advice };
  });
  const xfo = getHeader(headers, 'x-frame-options');
  const frameAncestors = csp && /frame-ancestors/i.test(csp);
  result.push({
    header: 'x-frame-options / frame-ancestors',
    present: xfo !== null || Boolean(frameAncestors),
    value: xfo ?? (frameAncestors ? 'CSP frame-ancestors' : null),
    advice: 'Prevents clickjacking by controlling who may frame the page.',
  });
  return result;
}

export function corsHeaders(headers: readonly HttpHeader[]): HttpHeader[] {
  return headers.filter((h) => h.name.toLowerCase().startsWith('access-control-'));
}

export interface CacheSummary {
  directives: string[];
  summary: string;
}

export function summarizeCaching(headers: readonly HttpHeader[]): CacheSummary {
  const cacheControl = getHeader(headers, 'cache-control');
  const directives = cacheControl ? cacheControl.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean) : [];
  let summary: string;
  if (directives.includes('no-store')) summary = 'Never stored by caches.';
  else if (directives.includes('no-cache')) summary = 'Stored, but revalidated with the server before every use.';
  else if (directives.some((d) => d.startsWith('max-age=') || d.startsWith('s-maxage='))) {
    const maxAge = directives.find((d) => d.startsWith('s-maxage=')) ?? directives.find((d) => d.startsWith('max-age='));
    const seconds = Number(maxAge?.split('=')[1]);
    summary = Number.isFinite(seconds) ? `Cacheable for ${formatSeconds(seconds)}${directives.includes('private') ? ' (browser only)' : ''}.` : 'Cacheable.';
  } else if (getHeader(headers, 'expires')) summary = `Cacheable until ${getHeader(headers, 'expires')}.`;
  else if (getHeader(headers, 'etag') || getHeader(headers, 'last-modified')) summary = 'No explicit lifetime; browsers may cache heuristically and revalidate with ETag/Last-Modified.';
  else summary = 'No caching headers.';
  return { directives, summary };
}

function formatSeconds(seconds: number): string {
  if (seconds < 120) return `${seconds} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} days`;
}

export const SAMPLE_RESPONSE = [
  'HTTP/1.1 301 Moved Permanently',
  'Location: https://api.example.com/v1/users/42',
  'Content-Length: 0',
  '',
  'HTTP/2 200',
  'content-type: application/json; charset=utf-8',
  'cache-control: private, max-age=60',
  'etag: W/"2a-1b2c3d"',
  'access-control-allow-origin: *',
  'strict-transport-security: max-age=31536000; includeSubDomains',
  'x-content-type-options: nosniff',
  'set-cookie: session=abc123; Path=/; HttpOnly',
  'x-request-id: 7f3c9a',
  '',
  '{"id":42,"name":"Ada Lovelace","roles":["admin","author"],"profile":{"country":"UK","active":true,"score":9.5},"lastLogin":null}',
].join('\r\n');
