import { describe, expect, it } from 'vitest';
import {
  buildEncodedImageSnippets,
  decodeBase64ToImage,
  detectImageMimeFromBytes,
  encodeBytesToBase64,
} from './logic';

// Minimal 1x1 PNG header + bytes
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

describe('image-to-base64 logic', () => {
  it('encodes image bytes into raw Base64, Data URI, HTML <img>, and CSS snippets', () => {
    const snippets = buildEncodedImageSnippets(TINY_PNG, 'image/png', 'logo "dark".png', 32, 32);
    expect(snippets.dataUri.startsWith('data:image/png;base64,')).toBe(true);
    expect(snippets.htmlImgTag).toContain('alt="logo &quot;dark&quot;"');
    expect(snippets.htmlImgTag).toContain('width="32" height="32"');
    expect(snippets.cssBackgroundRule).toContain('background-image: url("data:image/png;base64,');
  });

  it('round-trips both Data URIs and raw Base64 with magic-byte MIME detection', () => {
    const rawB64 = encodeBytesToBase64(TINY_PNG);
    const decodedRaw = decodeBase64ToImage(rawB64);
    expect(decodedRaw.error).toBeNull();
    expect(decodedRaw.mimeType).toBe('image/png');
    expect(decodedRaw.extension).toBe('png');
    expect(Array.from(decodedRaw.bytes ?? [])).toEqual(Array.from(TINY_PNG));

    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectImageMimeFromBytes(svgBytes)?.mime).toBe('image/svg+xml');
    const svgUri = `data:image/svg+xml;base64,${encodeBytesToBase64(svgBytes)}`;
    const decodedSvg = decodeBase64ToImage(svgUri);
    expect(decodedSvg.error).toBeNull();
    expect(decodedSvg.mimeType).toBe('image/svg+xml');
  });

  it('returns empty output for empty input and rejects non-image or malformed Base64', () => {
    expect(decodeBase64ToImage('   ')).toEqual({
      bytes: null,
      mimeType: '',
      extension: '',
      error: null,
    });
    expect(decodeBase64ToImage('data:text/html;base64,PHNjcmlwdD4=').error).toMatch(
      /not an image\/\* type/,
    );
    expect(decodeBase64ToImage('@@@invalid@@@').error).toMatch(/Invalid Base64 characters/);
    expect(decodeBase64ToImage(btoa('hello plain text')).error).toMatch(
      /do not match a recognized image header/,
    );
  });
});
