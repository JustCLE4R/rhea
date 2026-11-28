import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BORDER_RADIUS_OPTIONS,
  DEFAULT_BOX_SHADOW_OPTIONS,
  DEFAULT_GRADIENT_OPTIONS,
  buildBorderRadiusCss,
  buildBoxShadowCss,
  buildGradientCss,
  hexToRgbaString,
} from './logic';

describe('css-visual-generator logic', () => {
  it('builds linear and radial CSS gradients with space-free Tailwind arbitrary classes', () => {
    const linear = buildGradientCss(DEFAULT_GRADIENT_OPTIONS);
    expect(linear.cssValue).toBe('linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)');
    expect(linear.tailwindClass).toBe(
      'bg-[linear-gradient(135deg,#6366f1_0%,#a855f7_50%,#ec4899_100%)]',
    );
    expect(linear.tailwindClass).not.toContain(' ');

    const radial = buildGradientCss({ ...DEFAULT_GRADIENT_OPTIONS, type: 'radial' });
    expect(radial.cssValue).toContain('radial-gradient(circle at center,');
  });

  it('builds single and layered box shadows with inset and rgba opacity', () => {
    expect(hexToRgbaString('#0f172a', 25)).toBe('rgba(15, 23, 42, 0.25)');

    const layered = buildBoxShadowCss(DEFAULT_BOX_SHADOW_OPTIONS);
    expect(layered.cssValue).toContain('0px 16px 32px -8px rgba(15, 23, 42, 0.22)');
    expect(layered.cssValue).toContain('0px 4px 10px -2px rgba(15, 23, 42, 0.1)');
    expect(layered.tailwindClass).not.toContain(' ');

    const singleInset = buildBoxShadowCss({
      ...DEFAULT_BOX_SHADOW_OPTIONS,
      includeAmbient: false,
      primary: { ...DEFAULT_BOX_SHADOW_OPTIONS.primary, inset: true },
    });
    expect(singleInset.cssValue.startsWith('inset ')).toBe(true);
  });

  it('builds linked and independent corner border-radius rules in px and %', () => {
    const linked = buildBorderRadiusCss(DEFAULT_BORDER_RADIUS_OPTIONS);
    expect(linked.cssValue).toBe('20px');
    expect(linked.tailwindClass).toBe('rounded-[20px]');

    const unlinked = buildBorderRadiusCss({
      ...DEFAULT_BORDER_RADIUS_OPTIONS,
      linked: false,
      topLeft: 24,
      topRight: 8,
      bottomRight: 24,
      bottomLeft: 8,
    });
    expect(unlinked.cssValue).toBe('24px 8px 24px 8px');
    expect(unlinked.tailwindClass).toBe('rounded-[24px_8px_24px_8px]');

    const clampedPercent = buildBorderRadiusCss({
      ...DEFAULT_BORDER_RADIUS_OPTIONS,
      linked: true,
      all: 999,
      unit: '%',
    });
    expect(clampedPercent.cssValue).toBe('50%');
  });
});
