/** `component` = encodeURIComponent (for values); `uri` = encodeURI (keeps :/?#&= intact). */
export type UrlScope = 'component' | 'uri';
export type UrlDirection = 'encode' | 'decode';

export interface CodecResult {
  output: string;
  error: string | null;
}

export interface QueryParam {
  key: string;
  value: string;
}

export interface ParsedUrl {
  /** Everything before `?` (scheme, host, path). Empty for a bare query string. */
  base: string;
  params: QueryParam[];
  /** Fragment without the leading `#`. */
  hash: string;
}

export interface ParseUrlResult {
  parsed: ParsedUrl | null;
  error: string | null;
}

export const SAMPLE_URL = 'https://example.com/search?q=hello%20world&lang=en&tags=a%2Cb#results';

export function encodeUrl(text: string, scope: UrlScope): CodecResult {
  try {
    return { output: scope === 'component' ? encodeURIComponent(text) : encodeURI(text), error: null };
  } catch {
    return { output: '', error: 'The text contains an unpaired surrogate character and cannot be encoded.' };
  }
}

export function decodeUrl(text: string, scope: UrlScope, plusAsSpace = false): CodecResult {
  const source = plusAsSpace ? text.replace(/\+/g, ' ') : text;
  try {
    return { output: scope === 'component' ? decodeURIComponent(source) : decodeURI(source), error: null };
  } catch {
    const bad = /%(?![0-9a-fA-F]{2})|%[0-9a-fA-F]{2}/.exec(source);
    return {
      output: '',
      error: bad
        ? `Malformed percent-encoding near "${source.slice(bad.index, bad.index + 6)}" (position ${bad.index + 1}).`
        : 'Malformed percent-encoding.',
    };
  }
}

export function convertUrl(text: string, direction: UrlDirection, scope: UrlScope, plusAsSpace = false): CodecResult {
  if (text === '') return { output: '', error: null };
  return direction === 'encode' ? encodeUrl(text, scope) : decodeUrl(text, scope, plusAsSpace);
}

/** Parses an absolute URL or a bare query string (`?a=1&b=2` / `a=1&b=2`). Never throws. */
export function parseUrl(input: string): ParseUrlResult {
  const text = input.trim();
  if (text === '') return { parsed: null, error: null };

  let url: URL | null;
  try {
    url = new URL(text);
  } catch {
    url = null;
  }

  if (url) {
    const base = url.href.split(/[?#]/)[0] ?? url.href;
    return {
      parsed: {
        base,
        params: [...url.searchParams].map(([key, value]) => ({ key, value })),
        hash: url.hash.replace(/^#/, ''),
      },
      error: null,
    };
  }

  if (/^\?/.test(text) || (/=/.test(text) && !/\s/.test(text) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text))) {
    const [query = '', hash = ''] = text.replace(/^\?/, '').split('#');
    return {
      parsed: {
        base: '',
        params: [...new URLSearchParams(query)].map(([key, value]) => ({ key, value })),
        hash,
      },
      error: null,
    };
  }

  return {
    parsed: null,
    error: 'Not a valid absolute URL. Include the scheme (e.g. https://), or paste a query string like ?a=1&b=2.',
  };
}

/** Rebuilds a URL from its parts. Empty keys are dropped; values are form-encoded. */
export function buildUrl({ base, params, hash }: ParsedUrl): string {
  const search = new URLSearchParams(
    params.filter((param) => param.key !== '').map((param) => [param.key, param.value]),
  ).toString();
  const query = search ? `?${search}` : '';
  const fragment = hash ? `#${hash.replace(/^#/, '')}` : '';
  return `${base}${query}${fragment}`;
}
