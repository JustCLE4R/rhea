import { describe, expect, it } from 'vitest';
import { SAMPLE_MARKDOWN, buildHtmlDocument, extractTitle, getMarkdownStats, renderMarkdown } from './logic';

describe('renderMarkdown', () => {
  it('renders headings, emphasis and lists', () => {
    const html = renderMarkdown('# Title\n\n**bold** and _it_\n\n- a\n- b');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>it</em>');
    expect(html).toContain('<li>a</li>');
  });

  it('supports GFM tables, task lists and strikethrough', () => {
    const html = renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~gone~~');
    expect(html).toContain('<table>');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('<del>gone</del>');
  });

  it('removes scripts, event handlers and javascript: URLs', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src="x.png" onerror="alert(1)">\n\n[click](javascript:alert(1))\n\n<a href="javascript:alert(2)">x</a>',
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onerror/i);
    expect(html).not.toMatch(/javascript:/i);
  });

  it('opens links in a new tab safely', () => {
    expect(renderMarkdown('[x](https://example.com)')).toContain('target="_blank" rel="noopener noreferrer"');
  });

  it('blocks remote images unless allowed, but keeps data/relative images', () => {
    const md = '![remote](https://tracker.example/pixel.png) ![local](./img.png) ![data](data:image/png;base64,AAAA)';
    const blocked = renderMarkdown(md, { breaks: false, allowRemoteImages: false });
    expect(blocked).not.toMatch(/ src="https:\/\/tracker/);
    expect(blocked).toContain('data-blocked-src="https://tracker.example/pixel.png"');
    expect(blocked).toMatch(/ src="\.\/img\.png"/);
    expect(blocked).toMatch(/ src="data:image\/png/);
    expect(renderMarkdown(md, { breaks: false, allowRemoteImages: true })).toMatch(/ src="https:\/\/tracker\.example\/pixel\.png"/);
    // protocol-relative URLs are remote too
    expect(renderMarkdown('![x](//cdn.example/x.png)')).not.toMatch(/ src="\/\/cdn\.example/);
  });

  it('honours the breaks option', () => {
    expect(renderMarkdown('a\nb', { breaks: true, allowRemoteImages: false })).toContain('<br>');
    expect(renderMarkdown('a\nb')).not.toContain('<br>');
  });

  it('returns an empty string for empty input', () => {
    expect(renderMarkdown('  \n')).toBe('');
  });

  it('renders the sample without the embedded script', () => {
    const html = renderMarkdown(SAMPLE_MARKDOWN);
    expect(html).toContain('<h2>Checklist</h2>');
    expect(html).not.toContain('alert(');
  });
});

describe('getMarkdownStats', () => {
  it('counts prose words, ignoring syntax and URLs', () => {
    expect(getMarkdownStats('# Hello **world**\n\n[link text](https://example.com/very/long)').words).toBe(4);
  });

  it('counts Unicode words and characters', () => {
    const stats = getMarkdownStats('héllo wörld 🚀');
    expect(stats.words).toBe(2);
    expect(stats.characters).toBe(13);
  });

  it('computes reading time at 200 words per minute', () => {
    expect(getMarkdownStats('word '.repeat(450)).readingMinutes).toBe(3);
    expect(getMarkdownStats('').readingMinutes).toBe(0);
  });
});

describe('export helpers', () => {
  it('builds a standalone HTML document with an escaped title', () => {
    const doc = buildHtmlDocument('<p>x</p>', 'A <b> & "B"');
    expect(doc.startsWith('<!doctype html>')).toBe(true);
    expect(doc).toContain('<title>A &#60;b&#62; &#38; &#34;B&#34;</title>');
    expect(doc).toContain('<p>x</p>');
  });

  it('extracts the first H1 as title', () => {
    expect(extractTitle('intro\n# My Doc\n## Sub')).toBe('My Doc');
    expect(extractTitle('no heading')).toBe('Document');
  });
});
