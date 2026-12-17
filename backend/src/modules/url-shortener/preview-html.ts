import { Parser } from 'htmlparser2';

/**
 * Pure helpers for the link preview (Batch 4.8, design §3): charset choice, a `<head>` metadata
 * reader built on the htmlparser2 tokenizer (it never builds a DOM and runs nothing), and the value
 * hygiene every destination-controlled string goes through before it is shown.
 */

export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 500;
export const SITE_NAME_MAX = 100;
const IMAGE_URL_MAX = 2048;

// Bidi controls can make `evil.com/moc.elpmaxe` read like another address; zero-width space and BOM hide text.
// ZWJ/ZWNJ (U+200D/U+200C) stay: emoji sequences and several scripts need them.
const INVISIBLE = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;
const CONTROL = /\p{Cc}/gu;
const WHITESPACE = /\s+/gu;

/** Strips control characters and bidi/invisible marks, collapses whitespace, trims and caps the length. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  // Tabs and line breaks are control characters too: turn them into spaces first so words do not merge.
  const text = value.replace(/[\t\n\r\f\v]/gu, ' ').replace(CONTROL, '').replace(INVISIBLE, '').replace(WHITESPACE, ' ').trim();
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, Math.max(0, max - 1)).join('').trimEnd()}…` : text;
}

export interface RawHeadMetadata {
  title: string | null;
  meta: Map<string, string>;
  charset: string | null;
}

/** Reads `<title>` and `<meta>` tags up to the end of `<head>`. First occurrence of a name wins. */
export function readHead(html: string): RawHeadMetadata {
  const result: RawHeadMetadata = { title: null, meta: new Map(), charset: null };
  let titleText: string | null = null;
  let inTitle = false;
  let svgDepth = 0;
  let done = false;

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (done) return;
        if (name === 'svg') svgDepth += 1;
        if (name === 'body') {
          done = true;
          return;
        }
        if (name === 'title' && svgDepth === 0 && titleText === null) {
          inTitle = true;
          titleText = '';
        } else if (name === 'meta') {
          const content = attribs.content;
          const key = (attribs.property ?? attribs.name ?? '').trim().toLowerCase();
          if (attribs.charset && result.charset === null) result.charset = attribs.charset.trim();
          if (attribs['http-equiv']?.toLowerCase() === 'content-type' && content && result.charset === null) {
            const found = /charset\s*=\s*["']?([\w:.-]+)/iu.exec(content.slice(0, 200));
            if (found?.[1]) result.charset = found[1];
          }
          if (key !== '' && content !== undefined && !result.meta.has(key)) result.meta.set(key, content);
        }
      },
      ontext(text) {
        if (inTitle && !done) titleText = (titleText ?? '') + text;
      },
      onclosetag(name) {
        if (name === 'svg' && svgDepth > 0) svgDepth -= 1;
        if (name === 'title') inTitle = false;
        if (name === 'head') done = true;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  // Feed in chunks and stop as soon as the head is over: the page body is never tokenized.
  const CHUNK = 16_384;
  for (let at = 0; at < html.length && !done; at += CHUNK) parser.write(html.slice(at, at + CHUNK));
  parser.end();
  result.title = titleText;
  return result;
}

const decoderLabelOk = (label: string): boolean => {
  try {
    new TextDecoder(label);
    return true;
  } catch {
    return false;
  }
};

function charsetFromContentType(contentType: string | null): string | null {
  if (!contentType) return null;
  const found = /;\s*charset\s*=\s*"?([\w:.-]+)"?/iu.exec(contentType.slice(0, 300));
  return found?.[1] ?? null;
}

/** Picks the encoding: byte-order mark, then the HTTP header, then `<meta charset>` in the first 4 KiB, else UTF-8. */
export function pickCharset(contentType: string | null, bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const header = charsetFromContentType(contentType);
  if (header && decoderLabelOk(header)) return header.toLowerCase();
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const declared = readHead(head).charset;
  if (declared && decoderLabelOk(declared)) return declared.toLowerCase();
  return 'utf-8';
}

export function decodeBody(bytes: Uint8Array, contentType: string | null): string {
  return new TextDecoder(pickCharset(contentType, bytes)).decode(bytes);
}

/** `true` for the two types that are parsed as web pages. */
export function isHtmlType(contentType: string | null): boolean {
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase();
  return type === 'text/html' || type === 'application/xhtml+xml';
}

/** An absolute http(s) URL for an `og:image` value, resolved against the page URL; null when unusable. */
export function resolveImageUrl(value: string | undefined, base: string): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > IMAGE_URL_MAX) return null;
  try {
    const url = new URL(trimmed, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username !== '' || url.password !== '') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export interface PreviewMeta {
  title: string;
  description: string;
  siteName: string;
  /** Absolute http(s) URL of the image, not yet fetched. */
  imageUrl: string | null;
}

export const EMPTY_META: PreviewMeta = { title: '', description: '', siteName: '', imageUrl: null };

const firstOf = (meta: Map<string, string>, keys: readonly string[]): string | undefined => {
  for (const key of keys) {
    const value = meta.get(key);
    if (value !== undefined && value.trim() !== '') return value;
  }
  return undefined;
};

/** Sanitised preview fields from a page body. `baseUrl` is the final URL, used to resolve a relative image. */
export function extractPreviewMeta(html: string, baseUrl: string): PreviewMeta {
  const head = readHead(html);
  return {
    title: cleanText(firstOf(head.meta, ['og:title', 'twitter:title']) ?? head.title, TITLE_MAX),
    description: cleanText(firstOf(head.meta, ['og:description', 'twitter:description', 'description']), DESCRIPTION_MAX),
    siteName: cleanText(head.meta.get('og:site_name'), SITE_NAME_MAX),
    imageUrl: resolveImageUrl(firstOf(head.meta, ['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src']), baseUrl),
  };
}
