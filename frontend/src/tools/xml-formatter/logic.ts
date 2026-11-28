import { XMLValidator } from 'fast-xml-parser';

export type XmlIndent = '2' | '4' | 'tab';

export interface XmlOptions {
  indent: XmlIndent;
  minify: boolean;
}

export interface XmlError {
  message: string;
  line?: number;
  column?: number;
}

export interface XmlResult {
  output: string;
  error: XmlError | null;
}

type TokenKind = 'open' | 'close' | 'selfClose' | 'text' | 'comment' | 'cdata' | 'pi' | 'doctype';

export interface XmlToken {
  kind: TokenKind;
  value: string;
  name?: string;
}

export const DEFAULT_XML_OPTIONS: XmlOptions = { indent: '2', minify: false };

export const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?><!-- Product catalog --><catalog xmlns="urn:example"><product id="p1" available="true"><name>Widget &amp; Co.</name><price currency="EUR">9.99</price><tags><tag>tools</tag><tag>home</tag></tags><description><![CDATA[Use <b>carefully</b>.]]></description></product><product id="p2"/></catalog>`;

const INDENTS: Record<XmlIndent, string> = { '2': '  ', '4': '    ', tab: '\t' };

/** Collapses whitespace inside a tag, but never inside quoted attribute values. */
function normalizeTag(tag: string): string {
  let result = '';
  let quote: string | null = null;
  let pendingSpace = false;
  for (const char of tag) {
    if (quote) {
      result += char;
      if (char === quote) quote = null;
    } else if (/\s/.test(char)) {
      pendingSpace = true;
    } else {
      if (pendingSpace && result !== '' && char !== '>' && !(char === '/' && result.length > 1)) result += ' ';
      pendingSpace = false;
      if (char === '"' || char === "'") quote = char;
      result += char;
    }
  }
  return result.replace(/\s*\/>$/, '/>').replace(/\s+>$/, '>');
}

function tagName(tag: string): string {
  return /^<\/?\s*([^\s/>]+)/.exec(tag)?.[1] ?? '';
}

/** Splits well-formed XML into tokens. Assumes the input already passed validation. */
export function tokenizeXml(xml: string): XmlToken[] {
  const tokens: XmlToken[] = [];
  let i = 0;
  const readUntil = (terminator: string, from: number): number => {
    const end = xml.indexOf(terminator, from);
    return end === -1 ? xml.length : end + terminator.length;
  };

  while (i < xml.length) {
    if (xml.startsWith('<!--', i)) {
      const end = readUntil('-->', i + 4);
      tokens.push({ kind: 'comment', value: xml.slice(i, end) });
      i = end;
    } else if (xml.startsWith('<![CDATA[', i)) {
      const end = readUntil(']]>', i + 9);
      tokens.push({ kind: 'cdata', value: xml.slice(i, end) });
      i = end;
    } else if (xml.startsWith('<?', i)) {
      const end = readUntil('?>', i + 2);
      tokens.push({ kind: 'pi', value: xml.slice(i, end) });
      i = end;
    } else if (xml.startsWith('<!', i)) {
      // DOCTYPE, possibly with an internal subset in [...]
      let depth = 0;
      let j = i + 2;
      for (; j < xml.length; j += 1) {
        const char = xml[j];
        if (char === '[') depth += 1;
        else if (char === ']') depth -= 1;
        else if (char === '>' && depth <= 0) break;
      }
      tokens.push({ kind: 'doctype', value: xml.slice(i, j + 1) });
      i = j + 1;
    } else if (xml[i] === '<') {
      let j = i + 1;
      let quote: string | null = null;
      for (; j < xml.length; j += 1) {
        const char = xml[j];
        if (quote) {
          if (char === quote) quote = null;
        } else if (char === '"' || char === "'") {
          quote = char;
        } else if (char === '>') {
          break;
        }
      }
      const raw = xml.slice(i, j + 1);
      const value = normalizeTag(raw);
      const kind: TokenKind = raw.startsWith('</') ? 'close' : /\/\s*>$/.test(raw) ? 'selfClose' : 'open';
      tokens.push({ kind, value, name: tagName(value) });
      i = j + 1;
    } else {
      const end = xml.indexOf('<', i);
      const stop = end === -1 ? xml.length : end;
      tokens.push({ kind: 'text', value: xml.slice(i, stop) });
      i = stop;
    }
  }
  return tokens;
}

function prettyPrint(tokens: XmlToken[], indentUnit: string): string {
  const lines: string[] = [];
  let level = 0;
  const pad = () => indentUnit.repeat(Math.max(0, level));

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] as XmlToken;
    const next = tokens[index + 1];
    const afterNext = tokens[index + 2];
    switch (token.kind) {
      case 'open': {
        // <a>text</a> and <a></a> stay on one line.
        if (next?.kind === 'text' && next.value.trim() !== '' && afterNext?.kind === 'close' && afterNext.name === token.name) {
          lines.push(`${pad()}${token.value}${next.value.trim()}${afterNext.value}`);
          index += 2;
        } else if (next?.kind === 'close' && next.name === token.name) {
          lines.push(`${pad()}${token.value}${next.value}`);
          index += 1;
        } else if (next?.kind === 'text' && next.value.trim() === '' && afterNext?.kind === 'close' && afterNext.name === token.name) {
          lines.push(`${pad()}${token.value}${afterNext.value}`);
          index += 2;
        } else {
          lines.push(`${pad()}${token.value}`);
          level += 1;
        }
        break;
      }
      case 'close':
        level -= 1;
        lines.push(`${pad()}${token.value}`);
        break;
      case 'text': {
        const text = token.value.trim();
        if (text) lines.push(`${pad()}${text}`);
        break;
      }
      default:
        lines.push(`${pad()}${token.value.trim()}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Drops formatting whitespace. Note: leading/trailing spaces inside text nodes are trimmed too. */
function minifyTokens(tokens: XmlToken[]): string {
  return tokens.map((token) => token.value.trim()).join('');
}

/** Validates XML; returns null when well-formed. */
export function validateXml(xml: string): XmlError | null {
  const result = XMLValidator.validate(xml, { allowBooleanAttributes: false });
  if (result === true) return null;
  return { message: result.err.msg, line: result.err.line, column: result.err.col };
}

/** Validates, then pretty-prints or minifies XML. Never throws. */
export function formatXml(input: string, options: XmlOptions = DEFAULT_XML_OPTIONS): XmlResult {
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (source.trim() === '') return { output: '', error: null };
  const error = validateXml(source.trim());
  if (error) return { output: '', error };
  const tokens = tokenizeXml(source.trim());
  return {
    output: options.minify ? minifyTokens(tokens) : prettyPrint(tokens, INDENTS[options.indent]),
    error: null,
  };
}

export function formatXmlError(error: XmlError): string {
  return error.line !== undefined ? `Line ${error.line}, column ${error.column ?? 1}: ${error.message}` : error.message;
}
