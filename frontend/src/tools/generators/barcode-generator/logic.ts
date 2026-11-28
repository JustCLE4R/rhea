import JsBarcode from 'jsbarcode';

export type BarcodeFormat = 'CODE128' | 'EAN13' | 'UPC' | 'CODE39' | 'ITF';

export interface BarcodeOptions {
  format: BarcodeFormat;
  barWidth: number;
  height: number;
  displayValue: boolean;
  lineColor: string;
  background: string;
}

export const DEFAULT_BARCODE_OPTIONS: BarcodeOptions = {
  format: 'CODE128',
  barWidth: 2,
  height: 90,
  displayValue: true,
  lineColor: '#18181b',
  background: '#ffffff',
};

export const BARCODE_SAMPLES: Record<BarcodeFormat, string> = {
  CODE128: 'UTILIX-2026-A1',
  EAN13: '590123412345',
  UPC: '03600029145',
  CODE39: 'ORDER-4829',
  ITF: '123456789012',
};

export const BARCODE_FORMAT_HINTS: Record<BarcodeFormat, string> = {
  CODE128: 'Printable ASCII text, numbers, and symbols',
  EAN13: '12 digits (check digit auto-calculated) or 13 digits with valid checksum',
  UPC: '11 digits (check digit auto-calculated) or 12 digits with valid checksum',
  CODE39: 'Uppercase A–Z, digits 0–9, space, and - . $ / + %',
  ITF: 'Even number of digits (0–9), e.g. 6, 8, 12, or 14 digits',
};

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function computeMod10CheckDigit(digits: string): number {
  // Standard GS1 Modulo-10 check digit from right to left (weights 3, 1, 3, 1, ...)
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const d = Number(digits[digits.length - 1 - i] ?? '0');
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** Validates format-specific barcode constraints with clear, actionable error messages. */
export function validateBarcodeInput(value: string, format: BarcodeFormat): string | null {
  if (value === '') return null;

  switch (format) {
    case 'CODE128':
      if (!/^[\x20-\x7E]+$/.test(value)) {
        return 'Code128 accepts standard printable ASCII characters (0x20–0x7E).';
      }
      return null;

    case 'EAN13': {
      if (!/^\d+$/.test(value)) {
        return 'EAN-13 accepts digits 0–9 only.';
      }
      if (value.length !== 12 && value.length !== 13) {
        return `EAN-13 requires 12 digits (or 13 with check digit), got ${value.length}.`;
      }
      if (value.length === 13) {
        const expected = computeMod10CheckDigit(value.slice(0, 12));
        if (Number(value[12]) !== expected) {
          return `Invalid EAN-13 check digit '${value[12]}': expected '${expected}' for '${value.slice(0, 12)}'.`;
        }
      }
      return null;
    }

    case 'UPC': {
      if (!/^\d+$/.test(value)) {
        return 'UPC-A accepts digits 0–9 only.';
      }
      if (value.length !== 11 && value.length !== 12) {
        return `UPC-A requires 11 digits (or 12 with check digit), got ${value.length}.`;
      }
      if (value.length === 12) {
        const expected = computeMod10CheckDigit(value.slice(0, 11));
        if (Number(value[11]) !== expected) {
          return `Invalid UPC-A check digit '${value[11]}': expected '${expected}' for '${value.slice(0, 11)}'.`;
        }
      }
      return null;
    }

    case 'CODE39':
      if (!/^[0-9A-Z\-.\s$/+%]+$/.test(value)) {
        return 'Code39 accepts uppercase A–Z, digits 0–9, spaces, and - . $ / + % only.';
      }
      return null;

    case 'ITF':
      if (!/^\d+$/.test(value)) {
        return 'ITF (Interleaved 2 of 5) accepts digits 0–9 only.';
      }
      if (value.length % 2 !== 0) {
        return `ITF requires an even number of digits, got ${value.length}.`;
      }
      return null;
  }
}

interface RawEncodingPiece {
  data?: string;
  text?: string;
  options?: { height?: number; fontSize?: number; textMargin?: number };
}

interface ObjectRendererHolder {
  encodings?: (RawEncodingPiece | RawEncodingPiece[])[];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface BarcodeSvgResult {
  svg: string;
  encodedText: string;
  error: string | null;
}

/**
 * Encodes a 1D barcode using `JsBarcode`'s DOM-free ObjectRenderer and emits clean standalone SVG.
 * Never throws on user input.
 */
export function generateBarcodeSvg(
  input: string,
  options: BarcodeOptions = DEFAULT_BARCODE_OPTIONS,
): BarcodeSvgResult {
  const trimmed = input.trim();
  if (trimmed === '') return { svg: '', encodedText: '', error: null };

  if (!HEX_COLOR.test(options.lineColor) || !HEX_COLOR.test(options.background)) {
    return {
      svg: '',
      encodedText: '',
      error: 'Bar color and background must be 6-digit hex colors (e.g. #18181b).',
    };
  }

  const preError = validateBarcodeInput(trimmed, options.format);
  if (preError) return { svg: '', encodedText: '', error: preError };

  const holder: ObjectRendererHolder = {};
  let isValid = true;
  try {
    JsBarcode(holder, trimmed, {
      format: options.format,
      width: options.barWidth,
      height: options.height,
      displayValue: options.displayValue,
      flat: true,
      valid: (ok: boolean) => {
        isValid = ok;
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { svg: '', encodedText: '', error: msg };
  }

  if (!isValid || !holder.encodings || holder.encodings.length === 0) {
    return {
      svg: '',
      encodedText: '',
      error: `Value '${trimmed}' is not valid for ${options.format}.`,
    };
  }

  const pieces: RawEncodingPiece[] = holder.encodings.flatMap((entry) =>
    Array.isArray(entry) ? entry : [entry],
  );
  const fullBits = pieces.map((p) => p.data ?? '').join('');
  const labelText = pieces.map((p) => p.text ?? '').join('').trim() || trimmed;

  const barWidth = Math.max(1, Math.min(6, options.barWidth));
  const barHeight = Math.max(30, Math.min(240, options.height));
  const margin = 12;
  const fontSize = 15;
  const textExtra = options.displayValue ? fontSize + 6 : 0;
  const totalWidth = fullBits.length * barWidth + margin * 2;
  const totalHeight = barHeight + textExtra + margin * 2;

  const commands: string[] = [];
  let idx = 0;
  while (idx < fullBits.length) {
    if (fullBits[idx] === '1') {
      let run = 1;
      while (idx + run < fullBits.length && fullBits[idx + run] === '1') run += 1;
      const x = margin + idx * barWidth;
      const w = run * barWidth;
      commands.push(`M${x} ${margin}h${w}v${barHeight}h-${w}z`);
      idx += run;
    } else {
      idx += 1;
    }
  }

  const textEl = options.displayValue
    ? `  <text x="${totalWidth / 2}" y="${margin + barHeight + fontSize + 2}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="${fontSize}" fill="${options.lineColor}">${escapeXml(labelText)}</text>`
    : '';

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}">`,
    `  <rect width="${totalWidth}" height="${totalHeight}" fill="${options.background}"/>`,
    `  <path d="${commands.join('')}" fill="${options.lineColor}"/>`,
    ...(textEl ? [textEl] : []),
    '</svg>',
  ].join('\n');

  return { svg, encodedText: labelText, error: null };
}
