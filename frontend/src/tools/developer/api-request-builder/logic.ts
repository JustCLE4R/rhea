/** Pure helpers for the API Request Builder (no DOM, no network). */

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type BodyMode = 'none' | 'json' | 'text' | 'form';

export interface KeyValueRow {
  id: string;
  enabled: boolean;
  key: string;
  value: string;
}

export interface RequestDraft {
  method: HttpMethod;
  url: string;
  params: KeyValueRow[];
  headers: KeyValueRow[];
  bodyMode: BodyMode;
  body: string;
  formRows: KeyValueRow[];
}

export interface BuiltRequest {
  method: HttpMethod;
  url: string;
  headers: [string, string][];
  body: string | null;
}

export interface BuildResult {
  request: BuiltRequest | null;
  errors: string[];
  warnings: string[];
}

let rowCounter = 0;
/** Row ids only need to be unique within the page (React keys). */
export function newRow(key = '', value = '', enabled = true): KeyValueRow {
  rowCounter += 1;
  return { id: `row-${rowCounter}`, enabled, key, value };
}

export const DEFAULT_TIMEOUT_MS = 30_000;
export const TIMEOUT_OPTIONS = [
  { value: '10000', label: '10 s' },
  { value: '30000', label: '30 s' },
  { value: '60000', label: '60 s' },
  { value: '120000', label: '120 s' },
] as const;

export function createDefaultDraft(): RequestDraft {
  return { method: 'GET', url: '', params: [newRow()], headers: [newRow()], bodyMode: 'none', body: '', formRows: [newRow()] };
}

export function createSampleDraft(): RequestDraft {
  return {
    method: 'POST',
    url: 'https://jsonplaceholder.typicode.com/posts',
    params: [newRow('source', 'utilix'), newRow()],
    headers: [newRow('Accept', 'application/json'), newRow()],
    bodyMode: 'json',
    body: '{\n  "title": "Hello from Utilix",\n  "body": "Sent from the browser",\n  "userId": 1\n}',
    formRows: [newRow()],
  };
}

/** Header names the browser silently drops or refuses to send from `fetch`. */
const FORBIDDEN_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'via',
]);

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export function isForbiddenHeader(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return FORBIDDEN_HEADERS.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-');
}

const active = (rows: readonly KeyValueRow[]) => rows.filter((r) => r.enabled && r.key.trim() !== '');

/** Merges enabled query params into the URL (existing query string is kept). */
export function buildUrl(rawUrl: string, params: readonly KeyValueRow[]): { url: string | null; error: string | null } {
  const text = rawUrl.trim();
  if (text === '') return { url: null, error: null };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { url: null, error: 'The URL is not valid.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { url: null, error: 'Only http:// and https:// URLs are supported.' };
  if (url.username || url.password) return { url: null, error: 'Put credentials in an Authorization header instead of the URL.' };
  // Append without re-serializing the existing query (URLSearchParams would rewrite `%20` as `+`).
  const extra = active(params).map((row) => `${encodeURIComponent(row.key.trim())}=${encodeURIComponent(row.value)}`);
  if (extra.length > 0) url.search = `${url.search ? `${url.search.slice(1)}&` : ''}${extra.join('&')}`;
  return { url: url.href, error: null };
}

export function buildRequest(draft: RequestDraft): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { url, error } = buildUrl(draft.url, draft.params);
  if (error) errors.push(error);
  if (!url && !error) errors.push('Enter a URL.');

  const headers: [string, string][] = [];
  for (const row of active(draft.headers)) {
    const name = row.key.trim();
    if (!HEADER_NAME.test(name)) {
      errors.push(`"${name}" is not a valid header name.`);
      continue;
    }
    if (/[\r\n]/.test(row.value)) {
      errors.push(`The "${name}" header value contains a line break.`);
      continue;
    }
    if (isForbiddenHeader(name)) {
      warnings.push(`Browsers don't allow setting "${name}"; it will be ignored.`);
      continue;
    }
    headers.push([name, row.value]);
  }
  const hasHeader = (name: string) => headers.some(([h]) => h.toLowerCase() === name);

  let body: string | null = null;
  const allowsBody = draft.method !== 'GET' && draft.method !== 'HEAD';
  if (draft.bodyMode !== 'none') {
    if (!allowsBody) {
      warnings.push(`${draft.method} requests can't have a body in the browser; the body is not sent.`);
    } else if (draft.bodyMode === 'json') {
      if (draft.body.trim() !== '') {
        try {
          JSON.parse(draft.body);
        } catch (e) {
          errors.push(`The JSON body is invalid: ${e instanceof Error ? e.message : 'parse error'}`);
        }
      }
      body = draft.body;
      if (!hasHeader('content-type')) headers.push(['Content-Type', 'application/json']);
    } else if (draft.bodyMode === 'text') {
      body = draft.body;
      if (!hasHeader('content-type')) headers.push(['Content-Type', 'text/plain;charset=UTF-8']);
    } else {
      const form = new URLSearchParams();
      for (const row of active(draft.formRows)) form.append(row.key.trim(), row.value);
      body = form.toString();
      if (!hasHeader('content-type')) headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
    }
  }

  if (errors.length > 0 || !url) return { request: null, errors, warnings };
  return { request: { method: draft.method, url, headers, body }, errors, warnings };
}

/** `curl` command for the request, single-quoted for POSIX shells. */
export function toCurl(request: BuiltRequest): string {
  const q = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
  const parts = ['curl'];
  if (request.method === 'HEAD') parts.push('-I');
  else if (request.method !== 'GET') parts.push('-X', request.method);
  parts.push(q(request.url));
  for (const [name, value] of request.headers) parts.push('-H', q(`${name}: ${value}`));
  if (request.body !== null && request.body !== '') parts.push('--data-raw', q(request.body));
  return parts.join(' \\\n  ');
}

export type ResponseLanguage = 'json' | 'xml' | 'html' | 'javascript' | 'css' | 'plain';

export function languageForContentType(contentType: string | null): ResponseLanguage {
  const type = (contentType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  if (type === 'application/json' || type.endsWith('+json') || type === 'application/problem+json') return 'json';
  if (type === 'text/html' || type === 'application/xhtml+xml') return 'html';
  if (type.endsWith('/xml') || type.endsWith('+xml')) return 'xml';
  if (type.includes('javascript') || type === 'application/ecmascript') return 'javascript';
  if (type === 'text/css') return 'css';
  return 'plain';
}

/** Pretty-prints JSON bodies; returns the original text for anything else or invalid JSON. */
export function formatBody(body: string, language: ResponseLanguage): string {
  if (language !== 'json' || body.trim() === '') return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

export function looksBinary(contentType: string | null, body: string): boolean {
  const type = (contentType ?? '').toLowerCase();
  if (/^(image|audio|video|font)\//.test(type) || type.includes('octet-stream') || type.includes('zip') || type.includes('pdf')) return true;
  const sample = body.slice(0, 2000);
  if (sample.length === 0) return false;
  const replacement = (sample.match(/�/g) ?? []).length;
  return replacement / sample.length > 0.1;
}

export type StatusTone = 'success' | 'redirect' | 'client-error' | 'server-error' | 'info' | 'opaque';

export function statusTone(status: number): StatusTone {
  if (status === 0) return 'opaque';
  if (status < 200) return 'info';
  if (status < 300) return 'success';
  if (status < 400) return 'redirect';
  if (status < 500) return 'client-error';
  return 'server-error';
}

export type FailureKind = 'network' | 'timeout' | 'aborted' | 'invalid';

/** Explains why a browser request failed; CORS and mixed content look like generic network errors. */
export function explainFailure(kind: FailureKind, url: string | null, pageIsHttps: boolean): string {
  if (kind === 'timeout') return 'The server did not answer before the timeout.';
  if (kind === 'aborted') return 'The request was cancelled.';
  if (kind === 'invalid') return 'The request could not be built. Check the URL and headers.';
  if (url?.startsWith('http://') && pageIsHttps) {
    return 'Blocked as mixed content: this page is served over HTTPS, so browsers refuse plain http:// requests. Use an https:// URL.';
  }
  return 'The browser blocked the request or could not reach the server. Most often the API does not allow cross-origin requests (CORS) from other sites; it can also be a DNS, TLS or connection problem. Try the same request with the "Copy as cURL" command in a terminal.';
}

export function parseTimeout(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1000 && n <= 120_000 ? n : DEFAULT_TIMEOUT_MS;
}
