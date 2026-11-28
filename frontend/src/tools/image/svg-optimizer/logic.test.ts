import { describe, expect, it } from 'vitest';
import { DEFAULT_SVG_OPTIMIZE_OPTIONS, SAMPLE_RAW_SVG, optimizeSvg } from './logic';

describe('svg-optimizer logic', () => {
  it('optimizes sample SVG by stripping comments, metadata, empty groups, and rounding precision', () => {
    const res = optimizeSvg(SAMPLE_RAW_SVG, DEFAULT_SVG_OPTIMIZE_OPTIONS);
    expect(res.error).toBeNull();
    expect(res.output).not.toContain('<!--');
    expect(res.output).not.toContain('<?xml');
    expect(res.output).not.toContain('<metadata');
    expect(res.output).not.toContain('inkscape:');
    expect(res.output).not.toContain('empty-layer');
    expect(res.output).toContain('cx="60.12"');
    expect(res.optimizedBytes).toBeLessThan(res.originalBytes);
    expect(res.savedPercent).toBeGreaterThan(35);
  });

  it('strips embedded <script> tags and inline on* event handlers for safety', () => {
    const malicious =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><circle cx="5" cy="5" r="4" onclick="evil()"/></svg>';
    const res = optimizeSvg(malicious);
    expect(res.error).toBeNull();
    expect(res.output).not.toContain('<script');
    expect(res.output).not.toContain('onload');
    expect(res.output).not.toContain('onclick');
  });

  it('supports pretty-printed output and handles empty or malformed inputs cleanly', () => {
    const pretty = optimizeSvg(SAMPLE_RAW_SVG, {
      ...DEFAULT_SVG_OPTIMIZE_OPTIONS,
      minifyWhitespace: false,
    });
    expect(pretty.output).toContain('\n  <g');

    expect(optimizeSvg('   ').output).toBe('');
    expect(optimizeSvg('   ').error).toBeNull();
    expect(optimizeSvg('<div>not an svg</div>').error).toMatch(/root <svg> element/);
    expect(optimizeSvg('<svg viewBox="0 0 10 10"><rect width="5" height="5"/>').error).toMatch(
      /Unclosed <svg>/,
    );
  });
});
