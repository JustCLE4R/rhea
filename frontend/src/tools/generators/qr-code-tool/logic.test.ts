import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QR_RENDER_OPTIONS,
  DEFAULT_VCARD,
  buildVCardPayload,
  buildWifiPayload,
  decodeQrPixels,
  generateQrSvg,
  renderQrToRgba,
} from './logic';

describe('QR Code payloads, SVG generation & jsQR round-trip decoding', () => {
  it('returns empty output and no error for empty input', () => {
    expect(generateQrSvg('')).toEqual({ svg: '', moduleCount: 0, error: null });
    expect(buildWifiPayload({ ssid: '  ', password: 'x', encryption: 'WPA', hidden: false })).toEqual({
      payload: '',
      error: null,
    });
    expect(buildVCardPayload(DEFAULT_VCARD)).toEqual({ payload: '', error: null });
  });

  it('escapes special characters in Wi-Fi payloads and builds valid vCards', () => {
    const wifi = buildWifiPayload({
      ssid: 'Cafe;Guest:5G',
      password: 'p"a\\ss',
      encryption: 'WPA',
      hidden: true,
    });
    expect(wifi.payload).toBe('WIFI:T:WPA;S:Cafe\\;Guest\\:5G;P:p\\"a\\\\ss;H:true;;');

    const vcard = buildVCardPayload({
      ...DEFAULT_VCARD,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
    });
    expect(vcard.payload).toContain('FN:Ada Lovelace');
    expect(vcard.payload).toContain('EMAIL:ada@example.com');
  });

  it('generates crisp SVG markup and validates hex colors', () => {
    const good = generateQrSvg('https://tools.yudistira.dev', DEFAULT_QR_RENDER_OPTIONS);
    expect(good.error).toBeNull();
    expect(good.svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(good.moduleCount).toBeGreaterThanOrEqual(21);

    expect(
      generateQrSvg('hello', { ...DEFAULT_QR_RENDER_OPTIONS, darkColor: 'red' }).error,
    ).toMatch(/6-digit hex/);
    expect(
      generateQrSvg('hello', {
        ...DEFAULT_QR_RENDER_OPTIONS,
        darkColor: '#000000',
        lightColor: '#000000',
      }).error,
    ).toMatch(/must differ/);
  });

  it('round-trips generated QR matrices through jsQR decoder', () => {
    const message = 'WIFI:T:WPA;S:UtilixLab;P:correct-horse-battery;;';
    const { data, width, height } = renderQrToRgba(message, 4, 4);
    const decoded = decodeQrPixels(data, width, height);
    expect(decoded).toEqual({ text: message, error: null });
  });

  it('reports clear message when an image contains no QR code', () => {
    const blank = new Uint8ClampedArray(64 * 64 * 4).fill(255);
    expect(decodeQrPixels(blank, 64, 64)).toEqual({
      text: null,
      error: 'No QR code detected in this image.',
    });
  });
});
