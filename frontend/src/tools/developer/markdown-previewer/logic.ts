import DOMPurify from 'dompurify';
import { Marked } from 'marked';

// Note: sanitising needs a DOM (DOMPurify), so this logic runs on the main thread, not in a Worker.

export interface RenderOptions {
  /** Treat single newlines as <br> (GitHub comments style). */
  breaks: boolean;
  /** Load images from remote URLs. Off by default: remote images leak your IP to third parties. */
  allowRemoteImages: boolean;
}

export interface MarkdownStats {
  words: number;
  characters: number;
  readingMinutes: number;
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = { breaks: false, allowRemoteImages: false };

export const SAMPLE_MARKDOWN = `# Project notes

Write **Markdown** on the left and see the _preview_ on the right.

## Checklist
- [x] Tables and task lists (GFM)
- [ ] ~~Strikethrough~~ works too

| Tool | Runs |
| ---- | ---- |
| Markdown previewer | In your browser |

\`\`\`ts
const greet = (name: string) => \`Hello, \${name}!\`;
\`\`\`

> HTML is sanitized: <script>alert('xss')</script> is removed.

[A link](https://example.com) opens in a new tab.
`;

const parser = new Marked({ gfm: true, async: false });

const REMOTE_URL = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
let allowRemoteImagesForCurrentCall = false;
let hooksInstalled = false;

function installHooks(): void {
  if (hooksInstalled) return;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if (node.tagName === 'IMG' && !allowRemoteImagesForCurrentCall) {
      const src = node.getAttribute('src') ?? '';
      if (REMOTE_URL.test(src)) {
        node.removeAttribute('src');
        node.removeAttribute('srcset');
        node.setAttribute('data-blocked-src', src);
        node.setAttribute('title', `Remote image blocked: ${src}`);
      }
    }
  });
  hooksInstalled = true;
}

/** Renders GFM Markdown to sanitized HTML (scripts, event handlers and javascript: URLs removed). */
export function renderMarkdown(markdown: string, options: RenderOptions = DEFAULT_RENDER_OPTIONS): string {
  if (markdown.trim() === '') return '';
  installHooks();
  const html = parser.parse(markdown, { breaks: options.breaks, async: false });
  allowRemoteImagesForCurrentCall = options.allowRemoteImages;
  try {
    return DOMPurify.sanitize(typeof html === 'string' ? html : '', { USE_PROFILES: { html: true } });
  } finally {
    allowRemoteImagesForCurrentCall = false;
  }
}

/** Approximate word count of the prose (Markdown syntax and URLs excluded) and reading time at 200 wpm. */
export function getMarkdownStats(markdown: string): MarkdownStats {
  const prose = markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');
  const words = prose.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0;
  return {
    words,
    characters: [...markdown].length,
    readingMinutes: words === 0 ? 0 : Math.max(1, Math.ceil(words / 200)),
  };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** Wraps sanitized HTML in a standalone, minimally styled HTML document for download. */
export function buildHtmlDocument(bodyHtml: string, title = 'Document'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.6;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#18181b}
pre,code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em}
pre{background:#f4f4f5;padding:1rem;border-radius:.5rem;overflow:auto}
code{background:#f4f4f5;padding:.1em .3em;border-radius:.25rem}pre code{background:none;padding:0}
table{border-collapse:collapse}th,td{border:1px solid #e4e4e7;padding:.4rem .6rem}
blockquote{border-left:3px solid #d4d4d8;margin:0;padding-left:1rem;color:#52525b}
img{max-width:100%}
</style>
</head>
<body>
${bodyHtml}
</body>
</html>
`;
}

/** Uses the first `# Heading` as the document title. */
export function extractTitle(markdown: string): string {
  return /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim() || 'Document';
}
