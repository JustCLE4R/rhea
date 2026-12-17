import { SHORT_LINK_PATH_PREFIX } from '@rhea/shared';
import { escapeHtml, ICON_HOME, renderShell } from './page-shell';
import type { PreviewView } from './preview';
import { describeHost } from './preview-warnings';
import { chooseImage, screenshotCaption } from './screenshot/heuristics';

/**
 * The preview page body for `GET /s/:code` (Batch 4.8, design §5). Everything that comes from the
 * destination (title, description, URLs) is escaped here and was cleaned by preview-html.ts first.
 */

const REST_MAX = 110;

interface ShownUrl {
  /** HTML (escaped): `https://` + emphasised host + the rest of the address. */
  html: string;
  host: string;
  /** The technical (punycode) host when it differs from the shown one. */
  asciiHost: string | null;
}

function shownUrl(raw: string): ShownUrl | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const info = describeHost(url.hostname);
  const host = url.port ? `${info.unicode}:${url.port}` : info.unicode;
  const rest = `${url.pathname === '/' ? '' : url.pathname}${url.search}${url.hash}`;
  const clipped = rest.length > REST_MAX ? `${rest.slice(0, REST_MAX - 1)}…` : rest;
  return {
    html: `${escapeHtml(url.protocol)}//<strong>${escapeHtml(host)}</strong>${escapeHtml(clipped)}`,
    host,
    asciiHost: info.isIdn ? info.ascii : null,
  };
}

export interface PreviewPageInput {
  code: string;
  view: PreviewView;
  /** `https://<site host>` from configuration, or null. Used only for the absolute Open Graph image URL. */
  origin: string | null;
  /** A stored, usable screenshot of the destination (Batch 4.9), or null. */
  screenshot?: { takenAt: number } | null;
  /** Epoch milliseconds "now", for the screenshot's age caption. */
  now?: number;
}

function toneFor(view: PreviewView): 'neutral' | 'warning' | 'danger' {
  if (view.blocked || view.warnings.some((w) => w.severity === 'danger')) return 'danger';
  return view.warnings.some((w) => w.severity === 'warning') ? 'warning' : 'neutral';
}

export function renderPreviewPage({ code, view, origin, screenshot = null, now = Date.now() }: PreviewPageInput): string {
  const target = shownUrl(view.targetUrl);
  const finalShown = view.finalUrl && view.finalUrl !== view.targetUrl ? shownUrl(view.finalUrl) : null;
  const host = target?.host ?? 'a website';
  const goPath = `${SHORT_LINK_PATH_PREFIX}${encodeURIComponent(code)}/go`;
  const imagePath = `${SHORT_LINK_PATH_PREFIX}${encodeURIComponent(code)}/image`;
  const shotPath = `${SHORT_LINK_PATH_PREFIX}${encodeURIComponent(code)}/screenshot`;
  const shown = view.blocked ? 'none' : chooseImage({ screenshot: screenshot !== null, ownImage: view.hasImage });
  const { meta } = view;

  const destination = target
    ? `<p class="dest">Destination: ${target.html}${target.asciiHost ? `<span class="alt">Technical form: <code>${escapeHtml(target.asciiHost)}</code></span>` : ''}${
        finalShown ? `<span class="alt">Ends up at: ${finalShown.html}</span>` : ''
      }</p>`
    : '';

  const hasDetails = !view.blocked && (meta.title !== '' || meta.description !== '' || meta.siteName !== '' || shown !== 'none');
  // The screenshot comes first, with its age as text (never inside the image); the destination's own image is the fallback.
  const picture =
    shown === 'screenshot' && screenshot
      ? `<figure class="shot"><img class="thumb" src="${shotPath}" alt="Screenshot of ${escapeHtml(host)}" width="1280" height="800" loading="lazy" decoding="async"><figcaption class="shotcap">${escapeHtml(screenshotCaption(screenshot.takenAt, now))}</figcaption></figure>`
      : shown === 'preview'
        ? `<img class="thumb" src="${imagePath}" alt="${escapeHtml(meta.title)}" loading="lazy" decoding="async">`
        : '';
  const details = hasDetails
    ? `${picture}${
        meta.siteName ? `<p class="site">${escapeHtml(meta.siteName)}</p>` : ''
      }${meta.title ? `<p class="ptitle">${escapeHtml(meta.title)}</p>` : ''}${meta.description ? `<p class="pdesc">${escapeHtml(meta.description)}</p>` : ''}`
    : '';

  const blockedMessage = view.outcome.kind === 'blocked' ? view.outcome.message : '';
  const warnings = view.blocked
    ? `<div class="stop" role="alert"><strong>Blocked</strong>${escapeHtml(blockedMessage)}</div>`
    : view.warnings.length > 0
      ? `<ul class="warnings" aria-label="Things to know before you continue">${view.warnings
          .map((w) => `<li class="${w.severity}"><span class="sr-only">${w.severity === 'danger' ? 'Warning: ' : w.severity === 'warning' ? 'Caution: ' : 'Note: '}</span>${escapeHtml(w.text)}</li>`)
          .join('')}</ul>`
      : '';

  const actions = view.blocked
    ? `<div class="actions"><a class="btn" href="/">${ICON_HOME}Go to Rhea</a></div>`
    : `<div class="actions"><a class="btn primary" href="${goPath}" rel="noopener noreferrer">Continue to site</a></div>
<p class="note">Not sure about this link? It is fine to close this tab instead.</p>`;

  const title = view.blocked ? 'Link blocked' : meta.title || `Link to ${host}`;
  const ogTitle = view.blocked || meta.title === '' ? `A short link to ${host}` : meta.title;
  const ogDescription = view.blocked || meta.description === '' ? 'Open the link to see where it leads. Rhea shows a preview first.' : meta.description;
  // Chat unfurls keep the destination's own image when it has one (made for unfurls); the screenshot only fills the gap.
  const ogImage = view.blocked || !origin ? null : view.hasImage ? `${origin}${imagePath}` : screenshot ? `${origin}${shotPath}` : null;
  const head = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Rhea">`,
    `<meta property="og:title" content="${escapeHtml(ogTitle)}">`,
    `<meta property="og:description" content="${escapeHtml(ogDescription)}">`,
    ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}">` : '',
    `<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">`,
  ]
    .filter((line) => line !== '')
    .join('\n');

  return renderShell({
    title,
    head: `${head}\n`,
    tone: toneFor(view),
    variant: 'preview',
    card: `<span class="eyebrow"><i></i>Link preview</span>
<h1>You\u2019re about to visit ${escapeHtml(host)}</h1>
${destination}
${details}
${warnings}
${actions}`,
  });
}
