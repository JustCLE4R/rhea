import { escapeHtml, ICON_HOME, ICON_LINK, renderShell } from './page-shell';
import { BLOCKED_MESSAGE } from './preview-warnings';

/**
 * Themed HTML page for `/s/:code` failures seen in a browser (404 deleted/unknown, 410 expired, 403 blocked,
 * 429, 503, 500). API clients keep getting RFC 9457 problem+json. The page shell, styles and CSP live in
 * page-shell.ts.
 */

export interface ErrorPageContent {
  eyebrow: string;
  title: string;
  /** May contain `{path}`, replaced with the escaped short path in a <code> chip. */
  body: string;
  tone: 'neutral' | 'warning' | 'danger';
}

const NOT_FOUND: ErrorPageContent = {
  eyebrow: 'Error 404 · Link not found',
  title: 'This short link leads nowhere',
  body: 'There is no link at {path}. Its owner may have deleted it, or the address was mistyped.',
  tone: 'neutral',
};
const INTERNAL: ErrorPageContent = {
  eyebrow: 'Error 500 · Something broke',
  title: 'Something went wrong',
  body: 'The server could not open {path}. Please try again in a moment.',
  tone: 'danger',
};

const CONTENT: Readonly<Record<string, ErrorPageContent>> = {
  LINK_NOT_FOUND: NOT_FOUND,
  LINK_EXPIRED: {
    eyebrow: 'Error 410 · Link expired',
    title: 'This short link has expired',
    body: 'The owner of {path} set it to stop working after a while. Ask them for a fresh link.',
    tone: 'warning',
  },
  LINK_BLOCKED: {
    eyebrow: 'Error 403 · Link blocked',
    title: 'This link is blocked',
    body: BLOCKED_MESSAGE,
    tone: 'danger',
  },
  RATE_LIMITED: {
    eyebrow: 'Error 429 · Too many requests',
    title: 'Slow down a little',
    body: 'You opened a lot of short links in a short time. Wait a minute, then try {path} again.',
    tone: 'warning',
  },
  SERVICE_DISABLED: {
    eyebrow: 'Error 503 · Paused',
    title: 'Short links are paused',
    body: 'The URL shortener is turned off on this server right now, so {path} cannot be opened.',
    tone: 'warning',
  },
  INTERNAL_ERROR: INTERNAL,
};

export function errorPageContent(code: string, status: number): ErrorPageContent {
  return CONTENT[code] ?? (status === 404 ? NOT_FOUND : INTERNAL);
}

export { escapeHtml, SHORT_LINK_PAGE_CSP } from './page-shell';

export interface ErrorPageInput {
  status: number;
  code: string;
  /** The short path as requested, e.g. `/s/test` (escaped and truncated here). */
  path: string;
}

export function renderShortLinkErrorPage({ status, code, path }: ErrorPageInput): string {
  const content = errorPageContent(code, status);
  const shownPath = path.length > 80 ? `${path.slice(0, 77)}…` : path;
  const body = escapeHtml(content.body).replace('{path}', `<code>${escapeHtml(shownPath)}</code>`);
  return renderShell({
    title: content.title,
    tone: content.tone,
    variant: 'error',
    statusBadge: status,
    card: `<span class="eyebrow"><i></i>${escapeHtml(content.eyebrow)}</span>
<h1>${escapeHtml(content.title)}</h1>
<p>${body}</p>
<div class="actions">
<a class="btn primary" href="/">${ICON_HOME}Go to Rhea</a>
<a class="btn" href="/tools/url-shortener">${ICON_LINK}Create a short link</a>
</div>`,
  });
}
