import { describe, expect, it } from 'vitest';
import { clampNumber, gradientLine, normalizeColor, normalizeRotation } from './editor-maths';

describe('editor maths', () => {
  it('clampNumber clamps, and rejects non-numbers', () => {
    expect(clampNumber(5, 0, 10, 1)).toBe(5);
    expect(clampNumber(-5, 0, 10, 1)).toBe(0);
    expect(clampNumber(50, 0, 10, 1)).toBe(10);
    expect(clampNumber(Number.NaN, 0, 10, 1)).toBe(1);
    expect(clampNumber(Infinity, 0, 10, 1)).toBe(1);
    expect(clampNumber('5', 0, 10, 1)).toBe(1);
    expect(clampNumber(undefined, 0, 10, 1)).toBe(1);
  });

  it('normalizeColor accepts only hex colours', () => {
    expect(normalizeColor('#FFF', '#000000')).toBe('#fff');
    expect(normalizeColor(' #11223344 ', '#000000')).toBe('#11223344');
    expect(normalizeColor('red', '#000000')).toBe('#000000');
    expect(normalizeColor('url(javascript:alert(1))', '#000000')).toBe('#000000');
    expect(normalizeColor('#12345', '#000000')).toBe('#000000');
    expect(normalizeColor(42, '#abcdef')).toBe('#abcdef');
    expect(normalizeColor('', '#abcdef')).toBe('#abcdef');
  });

  it('normalizeRotation folds into -180..180', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(190)).toBe(-170);
    expect(normalizeRotation(-190)).toBe(170);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(Object.is(normalizeRotation(-360), -0)).toBe(false);
  });

  it('gradientLine follows CSS angles', () => {
    const up = gradientLine(100, 200, 0);
    expect(up.x0).toBeCloseTo(0);
    expect(up.y0).toBeCloseTo(100);
    expect(up.y1).toBeCloseTo(-100);
    const right = gradientLine(100, 200, 90);
    expect(right.x0).toBeCloseTo(-50);
    expect(right.x1).toBeCloseTo(50);
    expect(gradientLine(100, 100, Number.NaN).y1).toBeCloseTo(-50);
  });
});
