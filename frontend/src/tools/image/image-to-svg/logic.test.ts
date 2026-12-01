import ImageTracer from 'imagetracerjs';
import { describe, expect, it } from 'vitest';
import { buildTracerOptions, DEFAULT_SETTINGS, finalizeSvg, percentChange, svgFileName, svgStats, targetSize } from './logic';

/** 8×8 image: left half red, right half blue. */
function twoColorImage() {
  const width = 8;
  const height = 8;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = x < 4 ? 220 : 20;
      data[i + 1] = 20;
      data[i + 2] = x < 4 ? 20 : 220;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

describe('buildTracerOptions', () => {
  it('maps settings to deterministic tracer options with a viewBox', () => {
    const options = buildTracerOptions(DEFAULT_SETTINGS);
    expect(options).toMatchObject({ numberofcolors: 16, ltres: 1, qtres: 1, pathomit: 8, colorsampling: 2, viewbox: true, strokewidth: 0, blurradius: 0 });
  });

  it('clamps colors and applies detail, smoothing and outlines', () => {
    expect(buildTracerOptions({ ...DEFAULT_SETTINGS, colors: 500 }).numberofcolors).toBe(64);
    expect(buildTracerOptions({ ...DEFAULT_SETTINGS, colors: 0 }).numberofcolors).toBe(2);
    expect(buildTracerOptions({ ...DEFAULT_SETTINGS, detail: 'high' })).toMatchObject({ ltres: 0.5, pathomit: 2 });
    expect(buildTracerOptions({ ...DEFAULT_SETTINGS, detail: 'low' })).toMatchObject({ pathomit: 24, linefilter: true });
    expect(buildTracerOptions({ ...DEFAULT_SETTINGS, smoothing: 5, outlines: true })).toMatchObject({ blurradius: 5, strokewidth: 1 });
  });
});

describe('targetSize', () => {
  it('downscales to the max dimension, keeps aspect and never upscales', () => {
    expect(targetSize(4000, 2000, 800)).toEqual({ width: 800, height: 400, scale: 0.2 });
    expect(targetSize(300, 600, 800)).toEqual({ width: 300, height: 600, scale: 1 });
    expect(targetSize(0, 10, 800)).toEqual({ width: 0, height: 0, scale: 0 });
    expect(targetSize(10000, 1, 800).height).toBe(1);
  });
});

describe('tracing with imagetracerjs', () => {
  it('produces an SVG with a viewBox and one path per color region', () => {
    const svg = finalizeSvg(ImageTracer.imagedataToSVG(twoColorImage(), buildTracerOptions({ ...DEFAULT_SETTINGS, colors: 2 })));
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox="0 0 8 8"');
    const stats = svgStats(svg);
    expect(stats.paths).toBeGreaterThanOrEqual(2);
    expect(stats.colors).toBe(2);
    expect(svg).not.toMatch(/<script|on\w+=/i);
  });
});

describe('helpers', () => {
  it('adds a viewBox when missing and drops invisible paths', () => {
    expect(finalizeSvg('<svg width="10" height="20" xmlns="x"><path opacity="0" d="M0 0"/><path d="M1 1"/></svg>')).toBe('<svg viewBox="0 0 10 20" width="10" height="20" xmlns="x"><path d="M1 1"/></svg>');
  });

  it('counts paths, bytes and colors', () => {
    expect(svgStats('<svg><path fill="rgb(1,2,3)"/><path fill="rgb(1,2,3)"/></svg>')).toEqual({ paths: 2, bytes: 61, colors: 1 });
  });

  it('names files and formats size changes', () => {
    expect(svgFileName('logo.final.png')).toBe('logo.final.svg');
    expect(svgFileName('.png')).toBe('image.svg');
    expect(percentChange(1000, 250)).toBe('-75%');
    expect(percentChange(100, 150)).toBe('+50%');
    expect(percentChange(0, 10)).toBe('');
  });
});
