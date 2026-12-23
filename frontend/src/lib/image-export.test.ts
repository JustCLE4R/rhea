import { describe, expect, it } from 'vitest';
import { EXPORT_FORMATS, EXPORT_SCALES, MAX_EXPORT_PIXELS, MAX_EXPORT_SIDE, exportFormat, planExport, safeFileName } from './image-export';

describe('export formats and caps', () => {
  it('lists PNG, JPEG and WebP only (no SVG) at 1x to 3x', () => {
    expect(EXPORT_FORMATS.map((format) => format.id)).toEqual(['png', 'jpeg', 'webp']);
    expect(EXPORT_SCALES).toEqual([1, 2, 3]);
    expect(exportFormat('webp').mime).toBe('image/webp');
    expect(exportFormat('svg').id).toBe('png');
  });

  it('planExport accepts sizes at the caps and rejects just past them', () => {
    expect(planExport(100, 100, 3)).toMatchObject({ ok: true, width: 300, height: 300, message: null, maxScale: 3 });
    expect(planExport(MAX_EXPORT_SIDE, 100, 1).ok).toBe(true);
    const wide = planExport(MAX_EXPORT_SIDE + 1, 100, 1);
    expect(wide.ok).toBe(false);
    expect(wide.maxScale).toBeNull();
    expect(wide.message).toContain('Make the canvas smaller');
    const side = planExport(4096, 100, 2);
    expect(side.ok).toBe(true);
    const over = planExport(4097, 100, 2);
    expect(over.ok).toBe(false);
    expect(over.maxScale).toBe(1);
    expect(over.message).toContain('Try 1× or lower');
    expect(planExport(5656, 5656, 1).ok).toBe(true);
    expect(5656 * 5656).toBeLessThanOrEqual(MAX_EXPORT_PIXELS);
    expect(planExport(5657, 5657, 1).ok).toBe(false);
    expect(planExport(3000, 3000, 2).message).toContain('MP');
    expect(planExport(2000, 2000, 3).maxScale).toBe(2);
  });

  it('planExport tolerates malformed input', () => {
    expect(planExport(Number.NaN, Number.NaN, Number.NaN)).toMatchObject({ ok: true, width: 1, height: 1 });
    expect(planExport(100, 100, 99).width).toBe(300);
    expect(planExport(100, 100, -4).width).toBe(100);
  });
});

describe('safeFileName', () => {
  it('uses the first line, safe characters and the right extension', () => {
    expect(safeFileName('Hello, World!\nsecond', 'text-image', 'png')).toBe('hello-world.png');
    expect(safeFileName('Café Ünïcode', 'text-image', 'jpg')).toBe('cafe-unicode.jpg');
    expect(safeFileName('\n\nreal line', 'text-image', 'webp')).toBe('real-line.webp');
    expect(safeFileName('a'.repeat(100), 'text-image', 'png')).toBe(`${'a'.repeat(40)}.png`);
    expect(safeFileName('../../etc/passwd', 'text-image', 'png')).toBe('etc-passwd.png');
  });

  it('falls back for symbols, emoji and empty text, and repairs a bad extension', () => {
    expect(safeFileName('!!!???', 'photo-collage', 'png')).toBe('photo-collage.png');
    expect(safeFileName('😀🎉', 'photo-collage', 'png')).toBe('photo-collage.png');
    expect(safeFileName('', 'photo-collage', 'png')).toBe('photo-collage.png');
    expect(safeFileName('\n  \n', 'photo-collage', 'webp')).toBe('photo-collage.webp');
    expect(safeFileName('ok', 'x', '../x')).toBe('ok.png');
    expect(safeFileName('ok', 'x', '')).toBe('ok.png');
    expect(safeFileName('ok', 'x', 'PNG')).toBe('ok.png');
  });

  it('never ends the base in a hyphen after cutting to 40 characters', () => {
    const name = safeFileName(`${'a'.repeat(39)} b`, 'x', 'png');
    expect(name).toBe(`${'a'.repeat(39)}.png`);
  });
});
