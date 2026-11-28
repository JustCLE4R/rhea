import { describe, expect, it } from 'vitest';
import {
  BARCODE_SAMPLES,
  DEFAULT_BARCODE_OPTIONS,
  generateBarcodeSvg,
  validateBarcodeInput,
  type BarcodeFormat,
} from './logic';

describe('barcode-generator logic', () => {
  it('returns empty output and no error for blank input', () => {
    expect(generateBarcodeSvg('')).toEqual({ svg: '', encodedText: '', error: null });
    expect(generateBarcodeSvg('   ')).toEqual({ svg: '', encodedText: '', error: null });
  });

  it('generates valid SVG barcodes for all 5 supported formats', () => {
    const formats: BarcodeFormat[] = ['CODE128', 'EAN13', 'UPC', 'CODE39', 'ITF'];
    for (const format of formats) {
      const res = generateBarcodeSvg(BARCODE_SAMPLES[format], {
        ...DEFAULT_BARCODE_OPTIONS,
        format,
      });
      expect(res.error).toBeNull();
      expect(res.svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
      expect(res.svg).toContain('<path d="M');
    }
  });

  it('computes EAN-13 and UPC-A check digits and rejects bad checksums', () => {
    // 590123412345 -> check digit 7
    const ean12 = generateBarcodeSvg('590123412345', { ...DEFAULT_BARCODE_OPTIONS, format: 'EAN13' });
    expect(ean12.error).toBeNull();
    expect(ean12.encodedText).toBe('5901234123457');

    const badEan13 = generateBarcodeSvg('5901234123450', {
      ...DEFAULT_BARCODE_OPTIONS,
      format: 'EAN13',
    });
    expect(badEan13.error).toMatch(/Invalid EAN-13 check digit '0': expected '7'/);

    const badUpc = generateBarcodeSvg('036000291459', { ...DEFAULT_BARCODE_OPTIONS, format: 'UPC' });
    expect(badUpc.error).toMatch(/Invalid UPC-A check digit/);
  });

  it('rejects odd-length ITF, lowercase CODE39, and non-ASCII CODE128', () => {
    expect(validateBarcodeInput('12345', 'ITF')).toMatch(/even number of digits/);
    expect(validateBarcodeInput('lowercase', 'CODE39')).toMatch(/uppercase A–Z/);
    expect(validateBarcodeInput('hello 🚀', 'CODE128')).toMatch(/printable ASCII/);
  });

  it('omits <text> label when displayValue is false and escapes XML characters', () => {
    const noText = generateBarcodeSvg('A<B>&"C"', {
      ...DEFAULT_BARCODE_OPTIONS,
      displayValue: false,
    });
    expect(noText.svg).not.toContain('<text');

    const withText = generateBarcodeSvg('A<B>&"C"', {
      ...DEFAULT_BARCODE_OPTIONS,
      displayValue: true,
    });
    expect(withText.svg).toContain('A&lt;B&gt;&amp;&quot;C&quot;');
  });
});
