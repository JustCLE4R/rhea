import { createHash } from 'node:crypto';

/**
 * Self-contained, themed HTML page for `/s/:code` failures seen in a browser (404 deleted/unknown,
 * 410 expired, 429, 503, 500). API clients keep getting RFC 9457 problem+json.
 *
 * Security: no external resources; one inline <style> and one inline <script>, both allowed by
 * SHA-256 hashes in the page's own CSP (computed below from the exact bytes). Every dynamic value is
 * HTML-escaped. The script only reads the app's saved theme from localStorage (same origin).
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

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

// Same logic as the inline theme script in frontend/index.html (key `tools-preferences`).
const THEME_SCRIPT =
  "(function(){var t='system';try{var s=JSON.parse(localStorage.getItem('tools-preferences')||'null');var v=s&&s.state&&s.state.theme;if(v==='light'||v==='dark'||v==='system')t=v;}catch(e){}" +
  "var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.add(d?'dark':'light');})();";

const LIGHT = `--bg:oklch(1 0 0);--fg:oklch(0.141 0.005 285.823);--card:oklch(1 0 0);--muted:oklch(0.967 0.001 286.375);--muted-fg:oklch(0.552 0.016 285.938);--border:oklch(0.92 0.004 286.32);--primary:oklch(0.21 0.006 285.885);--primary-fg:oklch(0.985 0 0);--tile:oklch(0.21 0.006 285.885);--tile-bg:oklch(1 0 0);--dot:oklch(0.141 0.005 285.823 / 7%);--violet:#7c3aed;--emerald:#059669;--glow-a:rgb(167 139 250 / 22%);--glow-b:rgb(52 211 153 / 18%);--warn:#b45309;--danger:oklch(0.577 0.245 27.325);`;
const DARK = `--bg:oklch(0.141 0.005 285.823);--fg:oklch(0.985 0 0);--card:oklch(0.175 0.005 285.823);--muted:oklch(0.274 0.006 286.033);--muted-fg:oklch(0.705 0.015 285.067);--border:oklch(1 0 0 / 10%);--primary:oklch(0.92 0.004 286.32);--primary-fg:oklch(0.21 0.006 285.885);--tile:oklch(0.985 0 0);--tile-bg:oklch(0.21 0.006 285.885);--dot:oklch(1 0 0 / 6%);--violet:#a78bfa;--emerald:#34d399;--glow-a:rgb(124 58 237 / 22%);--glow-b:rgb(16 185 129 / 16%);--warn:#fbbf24;--danger:oklch(0.704 0.191 22.216);`;

const STYLE = `:root{${LIGHT}color-scheme:light dark}
:root.dark{${DARK}}
@media (prefers-color-scheme:dark){:root:not(.light){${DARK}}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--fg);font-family:"Inter Variable","Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;display:grid;place-items:center;padding:24px;overflow-x:hidden;
background-image:radial-gradient(circle at 18% 22%,var(--glow-a),transparent 42%),radial-gradient(circle at 85% 80%,var(--glow-b),transparent 40%),radial-gradient(var(--dot) 1px,transparent 1px);background-size:auto,auto,22px 22px}
main{position:relative;width:100%;max-width:560px;text-align:center}
.status{position:absolute;inset:-34px 0 auto;font-size:clamp(120px,30vw,200px);font-weight:800;letter-spacing:-.04em;line-height:1;background:linear-gradient(90deg,var(--violet),var(--emerald));-webkit-background-clip:text;background-clip:text;color:transparent;opacity:.13;user-select:none;pointer-events:none}
.art{position:relative;width:200px;height:150px;margin:0 auto 8px}
.art svg{width:100%;height:100%;overflow:visible}
.float{animation:float 6s ease-in-out infinite}
.stray{animation:stray 5s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
.gem{animation:gem 3.2s ease-in-out infinite}
.ring{stroke-dasharray:5 9;animation:ring 16s linear infinite}
.spark{animation:spark 2.6s ease-in-out infinite}
.st{display:none}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
@keyframes stray{0%,100%{transform:translate(0,0) rotate(14deg)}50%{transform:translate(7px,-9px) rotate(26deg)}}
@keyframes gem{0%,100%{opacity:1}50%{opacity:.6}}
@keyframes ring{to{stroke-dashoffset:-280}}
@keyframes spark{0%,100%{opacity:.15}50%{opacity:.9}}
.card{position:relative;background:color-mix(in oklab,var(--card) 88%,transparent);backdrop-filter:blur(6px);border:1px solid var(--border);border-radius:14px;padding:28px 28px 24px;box-shadow:0 1px 2px rgb(0 0 0 / 5%),0 12px 40px -18px rgb(0 0 0 / 25%)}
.eyebrow{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;border:1px solid var(--border);border-radius:999px;padding:3px 10px;color:var(--muted-fg);background:var(--muted)}
.eyebrow i{width:6px;height:6px;border-radius:50%;background:var(--muted-fg)}
.tone-warning .eyebrow i{background:var(--warn)}
.tone-danger .eyebrow i{background:var(--danger)}
h1{font-size:clamp(22px,4.5vw,28px);font-weight:650;letter-spacing:-.02em;margin:14px 0 8px}
p{margin:0 auto;max-width:420px;font-size:14.5px;line-height:1.6;color:var(--muted-fg)}
code{font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em;color:var(--fg);background:var(--muted);border:1px solid var(--border);border-radius:6px;padding:1px 6px;word-break:break-all}
.actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:22px}
a.btn{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 14px;border-radius:8px;font-size:14px;font-weight:500;text-decoration:none;border:1px solid var(--border);color:var(--fg);background:var(--card);transition:background .15s,transform .15s}
a.btn:hover{background:var(--muted)}
a.btn:active{transform:translateY(1px)}
a.btn.primary{background:var(--primary);color:var(--primary-fg);border-color:transparent}
a.btn.primary:hover{opacity:.9}
a.btn:focus-visible{outline:3px solid color-mix(in oklab,var(--violet) 50%,transparent);outline-offset:2px}
a.btn svg{width:16px;height:16px}
footer{margin-top:18px;font-size:12px;color:var(--muted-fg);display:flex;align-items:center;justify-content:center;gap:8px}
footer svg{width:16px;height:16px}
@media (prefers-reduced-motion:reduce){.float,.stray,.gem,.ring,.spark{animation:none}.mv{display:none}.st{display:inline}}`;

const sha256Base64 = (text: string) => createHash('sha256').update(text, 'utf8').digest('base64');

/** CSP for every `/s/*` response: only the exact inline style + script of the error page may run. */
export const SHORT_LINK_PAGE_CSP = [
  "default-src 'none'",
  `style-src 'sha256-${sha256Base64(STYLE)}'`,
  `script-src 'sha256-${sha256Base64(THEME_SCRIPT)}'`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

// The Modular Nexus mark with its top-right tile knocked loose, inside the orbit ring from the README hero.
// Two planets on the orbit, drawn twice (behind the tile = whole orbit, in front = near half only) with
// identical timing so they appear to pass behind the logo. SMIL needs no script, so the CSP still holds.
const PLANETS =
  '<circle r="3.5" fill="var(--emerald)"><animateMotion dur="7s" repeatCount="indefinite"><mpath href="#orbit"/></animateMotion></circle>' +
  '<circle r="2.5" fill="var(--violet)"><animateMotion dur="7s" begin="-3.5s" repeatCount="indefinite"><mpath href="#orbit"/></animateMotion></circle>';

const ART = `<svg viewBox="0 0 200 150" aria-hidden="true" focusable="false">
<defs>
<path id="orbit" d="M 8 80 A 92 28 0 1 1 192 80 A 92 28 0 1 1 8 80 Z"/>
<clipPath id="near" clipPathUnits="userSpaceOnUse"><rect x="0" y="80" width="200" height="40"/></clipPath>
</defs>
<g transform="rotate(-12 100 80)">
<use class="ring" href="#orbit" fill="none" stroke="var(--violet)" stroke-opacity=".45" stroke-width="1"/>
<g class="mv">${PLANETS}</g>
<g class="st"><circle cx="40" cy="62" r="2.5" fill="var(--violet)"/></g>
</g>
<g class="float">
<rect x="58" y="38" width="84" height="84" rx="19" fill="var(--tile-bg)" stroke="var(--border)" stroke-width="2"/>
<rect x="75" y="55" width="20" height="20" rx="5" fill="var(--tile)"/>
<rect x="105" y="55" width="20" height="20" rx="5" fill="none" stroke="var(--muted-fg)" stroke-opacity=".6" stroke-width="1.5" stroke-dasharray="3 3"/>
<rect x="75" y="85" width="20" height="20" rx="5" fill="var(--tile)"/>
<rect x="105" y="85" width="20" height="20" rx="5" fill="var(--tile)"/>
<rect class="gem" x="90" y="70" width="20" height="20" rx="4.5" transform="rotate(45 100 80)" fill="var(--emerald)" stroke="var(--tile-bg)" stroke-width="5"/>
</g>
<rect class="stray" x="150" y="14" width="20" height="20" rx="5" fill="var(--tile)"/>
<circle class="spark" cx="142" cy="40" r="2" fill="var(--emerald)"/>
<circle class="spark" cx="160" cy="44" r="1.5" fill="var(--violet)"/>
<g transform="rotate(-12 100 80)">
<path d="M 8 80 A 92 28 0 0 0 192 80" fill="none" stroke="var(--emerald)" stroke-opacity=".55" stroke-width="1"/>
<g class="mv" clip-path="url(#near)">${PLANETS}</g>
<g class="st"><circle cx="160" cy="102" r="3.5" fill="var(--emerald)"/></g>
</g>
</svg>`;

const ICON_HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>';
const ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/></svg>';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="var(--tile)"/><rect x="7.2" y="7.2" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="18" y="7.2" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="7.2" y="18" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="18" y="18" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="12.6" y="12.6" width="6.8" height="6.8" rx="1.5" transform="rotate(45 16 16)" fill="#34d399" stroke="var(--tile)" stroke-width="2.2"/></svg>';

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
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(content.title)} · Rhea</title>
<script>${THEME_SCRIPT}</script>
<style>${STYLE}</style>
</head>
<body>
<main class="tone-${content.tone}">
<div class="status" aria-hidden="true">${status}</div>
<div class="art">${ART}</div>
<div class="card">
<span class="eyebrow"><i></i>${escapeHtml(content.eyebrow)}</span>
<h1>${escapeHtml(content.title)}</h1>
<p>${body}</p>
<div class="actions">
<a class="btn primary" href="/">${ICON_HOME}Go to Rhea</a>
<a class="btn" href="/tools/url-shortener">${ICON_LINK}Create a short link</a>
</div>
</div>
<footer>${LOGO}<span>Rhea · private web utilities</span></footer>
</main>
</body>
</html>`;
}
