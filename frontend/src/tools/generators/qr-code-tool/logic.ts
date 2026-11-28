import jsQR from 'jsqr';
import QRCode from 'qrcode';

export type QrErrorLevel = 'L' | 'M' | 'Q' | 'H';
export type QrContentMode = 'text' | 'wifi' | 'vcard';
export type WifiEncryption = 'WPA' | 'WEP' | 'nopass';

export interface WifiConfig {
  ssid: string;
  password: string;
  encryption: WifiEncryption;
  hidden: boolean;
}

export interface VCardConfig {
  firstName: string;
  lastName: string;
  organization: string;
  title: string;
  phone: string;
  email: string;
  url: string;
}

export interface QrRenderOptions {
  errorCorrectionLevel: QrErrorLevel;
  size: number;
  margin: number;
  darkColor: string;
  lightColor: string;
}

export const DEFAULT_QR_RENDER_OPTIONS: QrRenderOptions = {
  errorCorrectionLevel: 'M',
  size: 280,
  margin: 2,
  darkColor: '#18181b',
  lightColor: '#ffffff',
};

export const DEFAULT_WIFI: WifiConfig = {
  ssid: '',
  password: '',
  encryption: 'WPA',
  hidden: false,
};

export const DEFAULT_VCARD: VCardConfig = {
  firstName: '',
  lastName: '',
  organization: '',
  title: '',
  phone: '',
  email: '',
  url: '',
};

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function escapeWifiField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/** Builds a ZXing-compatible `WIFI:...;;` payload. */
export function buildWifiPayload(config: WifiConfig): { payload: string; error: string | null } {
  const ssid = config.ssid.trim();
  if (ssid === '') return { payload: '', error: null };
  const enc = config.encryption;
  const passPart = enc === 'nopass' ? '' : `P:${escapeWifiField(config.password)};`;
  const hiddenPart = config.hidden ? 'H:true;' : '';
  return {
    payload: `WIFI:T:${enc};S:${escapeWifiField(ssid)};${passPart}${hiddenPart};`,
    error: null,
  };
}

function cleanVCardLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

/** Builds a vCard 3.0 contact payload. */
export function buildVCardPayload(config: VCardConfig): { payload: string; error: string | null } {
  const first = cleanVCardLine(config.firstName);
  const last = cleanVCardLine(config.lastName);
  const org = cleanVCardLine(config.organization);
  if (first === '' && last === '' && org === '') {
    return { payload: '', error: null };
  }

  const fullName = [first, last].filter(Boolean).join(' ') || org;
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${last};${first};;;`, `FN:${fullName}`];
  if (org) lines.push(`ORG:${org}`);
  if (config.title.trim()) lines.push(`TITLE:${cleanVCardLine(config.title)}`);
  if (config.phone.trim()) lines.push(`TEL;TYPE=CELL:${cleanVCardLine(config.phone)}`);
  if (config.email.trim()) lines.push(`EMAIL:${cleanVCardLine(config.email)}`);
  if (config.url.trim()) lines.push(`URL:${cleanVCardLine(config.url)}`);
  lines.push('END:VCARD');
  return { payload: lines.join('\n'), error: null };
}

export interface QrSvgResult {
  svg: string;
  moduleCount: number;
  error: string | null;
}

/**
 * Synchronously generates a crisp, standalone SVG QR code from `payload` and `options`.
 * Validates colors strictly as 6-digit hex to prevent attribute injection. Never throws.
 */
export function generateQrSvg(
  payload: string,
  options: QrRenderOptions = DEFAULT_QR_RENDER_OPTIONS,
): QrSvgResult {
  if (payload === '') return { svg: '', moduleCount: 0, error: null };
  if (!HEX_COLOR.test(options.darkColor) || !HEX_COLOR.test(options.lightColor)) {
    return {
      svg: '',
      moduleCount: 0,
      error: 'Foreground and background colors must be 6-digit hex codes (e.g. #18181b).',
    };
  }
  if (options.darkColor.toLowerCase() === options.lightColor.toLowerCase()) {
    return {
      svg: '',
      moduleCount: 0,
      error: 'Foreground and background colors must differ so scanners can read the code.',
    };
  }

  try {
    const qr = QRCode.create(payload, {
      errorCorrectionLevel: options.errorCorrectionLevel,
    });
    const count = qr.modules.size;
    const margin = Math.max(0, Math.min(10, Math.trunc(options.margin)));
    const total = count + margin * 2;
    const width = Math.max(64, Math.min(2048, Math.trunc(options.size)));

    // Compact horizontal run-length SVG path for crisp subpixel-free rendering.
    const commands: string[] = [];
    for (let r = 0; r < count; r += 1) {
      let c = 0;
      while (c < count) {
        if (qr.modules.get(r, c)) {
          let run = 1;
          while (c + run < count && qr.modules.get(r, c + run)) run += 1;
          commands.push(`M${c + margin} ${r + margin}h${run}v1h-${run}z`);
          c += run;
        } else {
          c += 1;
        }
      }
    }

    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${width}" height="${width}" shape-rendering="crispEdges">`,
      `  <rect width="${total}" height="${total}" fill="${options.lightColor}"/>`,
      `  <path d="${commands.join('')}" fill="${options.darkColor}"/>`,
      '</svg>',
    ].join('\n');

    return { svg, moduleCount: count, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { svg: '', moduleCount: 0, error: message };
  }
}

/** Renders a QR code matrix into an RGBA pixel buffer (useful for testing and headless decoding). */
export function renderQrToRgba(
  payload: string,
  scale = 4,
  margin = 4,
): { data: Uint8ClampedArray; width: number; height: number } {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const modules = qr.modules.size;
  const side = (modules + margin * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4);
  data.fill(255); // white background + opaque alpha

  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      if (!qr.modules.get(r, c)) continue;
      const startY = (r + margin) * scale;
      const startX = (c + margin) * scale;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const offset = ((startY + dy) * side + (startX + dx)) * 4;
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 255;
        }
      }
    }
  }
  return { data, width: side, height: side };
}

export interface QrScanResult {
  text: string | null;
  error: string | null;
}

/** Decodes a QR code from raw RGBA pixels via `jsqr`. Never throws. */
export function decodeQrPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): QrScanResult {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return { text: null, error: 'Invalid image dimensions.' };
  }
  const match = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  if (!match) {
    return { text: null, error: 'No QR code detected in this image.' };
  }
  return { text: match.data, error: null };
}
