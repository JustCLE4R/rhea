/**
 * Pure TypeScript SVG optimizer & sanitizer.
 * Strips XML prologs/comments, editor metadata, unsafe <script>/on* handlers, empty groups,
 * rounds coordinate precision, and minifies or pretty-prints SVG markup.
 * No React, no DOM APIs, never throws on user input.
 */

export interface SvgOptimizeOptions {
  stripCommentsAndProlog: boolean;
  stripEditorMetadata: boolean;
  removeEmptyGroups: boolean;
  roundNumbers: boolean;
  precision: 0 | 1 | 2 | 3 | 4;
  minifyWhitespace: boolean;
}

export const DEFAULT_SVG_OPTIMIZE_OPTIONS: SvgOptimizeOptions = {
  stripCommentsAndProlog: true,
  stripEditorMetadata: true,
  removeEmptyGroups: true,
  roundNumbers: true,
  precision: 2,
  minifyWhitespace: true,
};

export const SAMPLE_RAW_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Exported from Vector Studio 4.2 -->
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
     inkscape:version="1.3.2"
     viewBox="0 0 120.0000 120.0000"
     width="120"
     height="120">
  <metadata>Created with Inkscape — project internal asset</metadata>
  <sodipodi:namedview pagecolor="#ffffff" bordercolor="#666666" />
  <defs></defs>
  <g id="empty-layer">   </g>
  <g data-name="badge-bg">
    <rect x="10.0000" y="10.0000" width="100.0000" height="100.0000" rx="22.5000" fill="#6366f1"></rect>
    <circle cx="60.123456" cy="60.987654" r="28.444444" fill="#ffffff" fill-opacity="0.92000"></circle>
    <path d="M 48.25000 60.50000 L 56.75000 69.00000 L 73.50000 52.25000" stroke="#4f46e5" stroke-width="6.0000" stroke-linecap="round" stroke-linejoin="round" fill="none"></path>
  </g>
</svg>`;

export interface SvgOptimizeResult {
  output: string;
  originalBytes: number;
  optimizedBytes: number;
  savedBytes: number;
  savedPercent: number;
  error: string | null;
}

const textEncoder = new TextEncoder();

function roundFloatsInText(text: string, precision: number): string {
  // Match floating-point numbers with a decimal fraction (avoid touching hex colors like #6366f1)
  return text.replace(/(?<![#A-Za-z0-9_-])(-?\d+\.\d+)(?![A-Za-z_])/g, (match) => {
    const num = Number(match);
    if (!Number.isFinite(num)) return match;
    return String(Number(num.toFixed(precision)));
  });
}

function prettyFormatSvg(minified: string): string {
  const tokens = minified.replace(/>\s*</g, '>\n<').split('\n');
  let indent = 0;
  const lines: string[] = [];

  for (const rawToken of tokens) {
    const token = rawToken.trim();
    if (!token) continue;

    const isClosing = /^<\//.test(token);
    const isSelfClosing = /\/>$/.test(token) || /^<[?!]/.test(token);
    const hasInlineClose = /^<([A-Za-z0-9:_-]+)(?:\s[^>]*)?>.*<\/\1>$/.test(token);

    if (isClosing) {
      indent = Math.max(0, indent - 1);
    }

    lines.push(`${'  '.repeat(indent)}${token}`);

    if (!isClosing && !isSelfClosing && !hasInlineClose && /^<[A-Za-z]/.test(token)) {
      indent += 1;
    }
  }

  return lines.join('\n');
}

/** Optimizes raw SVG markup according to `options`. Never throws on malformed input. */
export function optimizeSvg(
  input: string,
  options: SvgOptimizeOptions = DEFAULT_SVG_OPTIMIZE_OPTIONS,
): SvgOptimizeResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      output: '',
      originalBytes: 0,
      optimizedBytes: 0,
      savedBytes: 0,
      savedPercent: 0,
      error: null,
    };
  }

  if (!/<svg[\s>]/i.test(trimmed)) {
    return {
      output: '',
      originalBytes: textEncoder.encode(input).length,
      optimizedBytes: 0,
      savedBytes: 0,
      savedPercent: 0,
      error: 'Input does not contain a root <svg> element.',
    };
  }

  const hasClosingSvg = /<\/svg\s*>/i.test(trimmed) || /<svg[^>]*\/>/i.test(trimmed);
  if (!hasClosingSvg) {
    return {
      output: '',
      originalBytes: textEncoder.encode(input).length,
      optimizedBytes: 0,
      savedBytes: 0,
      savedPercent: 0,
      error: 'Unclosed <svg> element: missing "</svg>" closing tag.',
    };
  }

  let s = trimmed;

  // Always strip dangerous active script tags and inline on* event attributes
  s = s.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  s = s.replace(/<script\b[^>]*\/>/gi, '');
  s = s.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');

  if (options.stripCommentsAndProlog) {
    s = s.replace(/<\?xml[\s\S]*?\?>/gi, '');
    s = s.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
    s = s.replace(/<!--[\s\S]*?-->/g, '');
  }

  if (options.stripEditorMetadata) {
    s = s.replace(/<metadata\b[\s\S]*?<\/metadata\s*>/gi, '');
    s = s.replace(/<(?:sodipodi|inkscape):[A-Za-z0-9_-]+\b[\s\S]*?<\/(?:sodipodi|inkscape):[A-Za-z0-9_-]+\s*>/gi, '');
    s = s.replace(/<(?:sodipodi|inkscape):[A-Za-z0-9_-]+\b[^>]*\/>/gi, '');
    s = s.replace(/\s+xmlns:(?:inkscape|sodipodi|sketch|dc|cc|rdf)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    s = s.replace(/\s+(?:inkscape|sodipodi|sketch):[A-Za-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    s = s.replace(/\s+data-name\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    s = s.replace(/\s+xml:space\s*=\s*(?:"preserve"|'preserve')/gi, '');
  }

  // Collapse paired empty tags like <rect ...></rect> into self-closing <rect .../>
  s = s.replace(/<([A-Za-z0-9:_-]+)(\s[^>]*?)?>\s*<\/\1\s*>/g, (_, tag: string, attrs?: string) => {
    const cleanAttrs = attrs ? attrs.trimEnd() : '';
    return `<${tag}${cleanAttrs}/>`;
  });

  if (options.removeEmptyGroups) {
    let previous = '';
    while (previous !== s) {
      previous = s;
      s = s.replace(/<(?:g|defs)\b[^>]*\/>/gi, '');
      s = s.replace(/<(?:g|defs)\b[^>]*>\s*<\/(?:g|defs)\s*>/gi, '');
    }
  }

  if (options.roundNumbers) {
    s = roundFloatsInText(s, options.precision);
  }

  // Normalize internal tag whitespace
  s = s.replace(/<[A-Za-z0-9:_-]+(?:\s+[^<>]*?)?\/?>/g, (tagMatch) =>
    tagMatch
      .replace(/\s+/g, ' ')
      .replace(/\s+\/>$/, '/>')
      .replace(/\s+>$/, '>'),
  );

  // Normalize path `d="..."` whitespace
  s = s.replace(/\bd="([^"]*)"/g, (_, d: string) => {
    const compactD = d
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*([MLHVCSQTAZmlhvcsqtaz,])\s*/g, '$1')
      .replace(/,/g, ' ');
    return `d="${compactD}"`;
  });

  const minified = s.replace(/>\s+</g, '><').trim();
  const output = options.minifyWhitespace ? minified : prettyFormatSvg(minified);

  const originalBytes = textEncoder.encode(input).length;
  const optimizedBytes = textEncoder.encode(output).length;
  const savedBytes = originalBytes - optimizedBytes;
  const savedPercent =
    originalBytes > 0 ? Number(((savedBytes / originalBytes) * 100).toFixed(1)) : 0;

  return {
    output,
    originalBytes,
    optimizedBytes,
    savedBytes,
    savedPercent,
    error: null,
  };
}
