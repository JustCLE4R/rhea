import { describe, expect, it } from 'vitest';
import { DEFAULT_XML_OPTIONS, SAMPLE_XML, formatXml, formatXmlError, tokenizeXml, validateXml, type XmlOptions } from './logic';

const opts = (overrides: Partial<XmlOptions> = {}): XmlOptions => ({ ...DEFAULT_XML_OPTIONS, ...overrides });

describe('formatXml: pretty print', () => {
  it('indents nested elements and keeps text-only elements inline', () => {
    expect(formatXml('<a><b>text</b><c><d/></c></a>', opts()).output).toBe(
      '<a>\n  <b>text</b>\n  <c>\n    <d/>\n  </c>\n</a>\n',
    );
  });

  it('supports 4-space and tab indentation', () => {
    expect(formatXml('<a><b/></a>', opts({ indent: '4' })).output).toBe('<a>\n    <b/>\n</a>\n');
    expect(formatXml('<a><b/></a>', opts({ indent: 'tab' })).output).toBe('<a>\n\t<b/>\n</a>\n');
  });

  it('preserves comments, CDATA, processing instructions and DOCTYPE', () => {
    const { output } = formatXml('<?xml version="1.0"?><!DOCTYPE note [<!ELEMENT note (#PCDATA)>]><!-- c --><note><![CDATA[<raw>]]></note>', opts());
    expect(output).toBe(
      '<?xml version="1.0"?>\n<!DOCTYPE note [<!ELEMENT note (#PCDATA)>]>\n<!-- c -->\n<note>\n  <![CDATA[<raw>]]>\n</note>\n',
    );
  });

  it('keeps empty elements on one line and handles whitespace-only content', () => {
    expect(formatXml('<a><b></b><c>  \n </c></a>', opts()).output).toBe('<a>\n  <b></b>\n  <c></c>\n</a>\n');
  });

  it('normalises whitespace in tags but not inside attribute values', () => {
    expect(formatXml('<a\n   x="1   2"\n   y=\'a > b\'   />', opts()).output).toBe('<a x="1   2" y=\'a > b\'/>\n');
  });

  it('formats the sample and keeps entities intact', () => {
    const { output, error } = formatXml(SAMPLE_XML, opts());
    expect(error).toBeNull();
    expect(output).toContain('    <name>Widget &amp; Co.</name>');
    expect(output).toContain('<![CDATA[Use <b>carefully</b>.]]>');
  });

  it('handles a BOM and Unicode text', () => {
    expect(formatXml('﻿<a>héllo 🚀</a>', opts()).output).toBe('<a>héllo 🚀</a>\n');
  });
});

describe('formatXml: minify', () => {
  it('removes formatting whitespace between tags', () => {
    expect(formatXml('<a>\n  <b>  text  </b>\n  <c/>\n</a>\n', opts({ minify: true })).output).toBe('<a><b>text</b><c/></a>');
  });
});

describe('validation', () => {
  it.each([
    ['<a><b></a>', 1],
    ['<a>\n<b attr=noquotes/></a>', 2],
    ['<a></a><b></b>', 1],
  ])('reports errors for %j with a line number', (xml, line) => {
    const result = formatXml(xml, opts());
    expect(result.output).toBe('');
    expect(result.error?.line).toBe(line);
    expect(result.error?.message).toBeTruthy();
  });

  it('accepts well-formed XML', () => {
    expect(validateXml('<a x="1"><b/></a>')).toBeNull();
  });

  it('formats error messages', () => {
    expect(formatXmlError({ message: 'Bad', line: 3, column: 7 })).toBe('Line 3, column 7: Bad');
  });

  it('returns empty output for empty input', () => {
    expect(formatXml('   ')).toEqual({ output: '', error: null });
  });
});

describe('tokenizeXml', () => {
  it('does not end tags at > inside quoted attributes', () => {
    expect(tokenizeXml('<a t="x>y"></a>').map((token) => token.kind)).toEqual(['open', 'close']);
  });
});
