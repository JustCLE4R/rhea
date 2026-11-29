import { describe, expect, it, vi } from 'vitest';
import {
  computePreviewScale,
  renderPdfThumbnails,
  revokePreviewUrls,
} from './pdf-thumbnails';

describe('pdf-thumbnails helper', () => {
  it('computes bounded preview scale factors from PDF point dimensions', () => {
    // Standard A4 (595 x 842 pt) targeting 280px max side
    const scaleA4 = computePreviewScale(595, 842, 280);
    expect(scaleA4).toBeCloseTo(280 / 842, 4);

    // Very small stamp-sized page clamps at 2.5x max upscale
    expect(computePreviewScale(50, 50, 400)).toBe(2.5);

    // Huge architectural sheet clamps at 0.2x minimum scale
    expect(computePreviewScale(5000, 5000, 200)).toBe(0.2);
  });

  it('revokes object URLs safely and short-circuits invalid or pre-aborted inputs', async () => {
    const spy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    revokePreviewUrls(['blob:one', '', 'blob:two']);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith('blob:one');
    expect(spy).toHaveBeenCalledWith('blob:two');

    const emptyRes = await renderPdfThumbnails({ pdfBytes: new Uint8Array([1, 2]) });
    expect(emptyRes.error).toMatch(/Invalid PDF/i);

    const controller = new AbortController();
    controller.abort();
    const abortedRes = await renderPdfThumbnails({
      pdfBytes: new TextEncoder().encode('%PDF-1.7'),
      signal: controller.signal,
    });
    expect(abortedRes.cancelled).toBe(true);
    expect(abortedRes.error).toBeNull();
  });
});
