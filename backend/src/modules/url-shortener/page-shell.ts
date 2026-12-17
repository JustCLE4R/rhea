import { createHash } from 'node:crypto';

/**
 * The shared shell of every themed `/s/*` page (Batch 4.8 split it out of error-page.ts): theme script,
 * styles, the CSP that allows exactly those two inline blocks (+ `img-src 'self'` for the proxied preview
 * image), the artwork and the footer. The error pages (error-page.ts) and the preview page
 * (preview-page.ts) only supply their body.
 *
 * Security: no external resources; every dynamic value is HTML-escaped by the caller (use `escapeHtml`).
 */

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
.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
main.wide{max-width:640px;text-align:left}
main.wide .card{padding:24px}
main.wide .eyebrow{margin-bottom:2px}
main.wide h1{margin:12px 0 10px;font-size:clamp(20px,5vw,26px);overflow-wrap:anywhere}
main.wide p{margin:0;max-width:none}
.dest{margin:0 0 4px;font-size:15px;line-height:1.5;color:var(--muted-fg);overflow-wrap:anywhere;word-break:break-word}
.dest strong{color:var(--fg);font-weight:650}
.dest .alt{display:block;font-size:12.5px;margin-top:2px}
.dest .alt code{word-break:break-all}
.thumb{display:block;width:100%;max-height:280px;object-fit:cover;border-radius:10px;border:1px solid var(--border);margin:14px 0 0;background:var(--muted)}
.shot{margin:14px 0 0}
.shot .thumb{height:auto;margin:0;max-height:none;aspect-ratio:1280/800;object-position:top}
.shotcap{margin:6px 0 0;font-size:12.5px;color:var(--muted-fg)}
.site{margin:14px 0 0;font-size:12.5px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:var(--muted-fg)}
.ptitle{margin:2px 0 0;font-size:16px;font-weight:650;line-height:1.4;color:var(--fg);overflow-wrap:anywhere}
.pdesc{margin:6px 0 0;font-size:14px;line-height:1.55;color:var(--muted-fg);overflow-wrap:anywhere}
ul.warnings{list-style:none;margin:16px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
ul.warnings li{border:1px solid var(--border);border-left-width:4px;border-radius:8px;padding:9px 12px;font-size:13.5px;line-height:1.5;color:var(--fg);background:var(--muted);overflow-wrap:anywhere}
ul.warnings li.warning{border-left-color:var(--warn)}
ul.warnings li.danger{border-left-color:var(--danger)}
ul.warnings li.info{border-left-color:var(--muted-fg)}
.stop{margin:16px 0 0;border:1px solid var(--danger);border-left-width:4px;border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.55;color:var(--fg);background:color-mix(in oklab,var(--danger) 8%,transparent)}
.stop strong{display:block;margin-bottom:2px;color:var(--danger)}
.note{margin-top:10px;font-size:12.5px}
main.wide .actions{justify-content:flex-start}
main.wide{padding:0}
@media (max-width:420px){body{padding:12px}main.wide .card{padding:18px 16px}.actions a.btn{width:100%;justify-content:center}}
@media (prefers-reduced-motion:reduce){.float,.stray,.gem,.ring,.spark{animation:none}.mv{display:none}.st{display:inline}}`;

const sha256Base64 = (text: string) => createHash('sha256').update(text, 'utf8').digest('base64');

/** CSP for every `/s/*` response: only the exact inline style + script of the error page may run. */
export const SHORT_LINK_PAGE_CSP = [
  "default-src 'none'",
  "img-src 'self'",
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

export const ICON_HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>';
export const ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/></svg>';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="var(--tile)"/><rect x="7.2" y="7.2" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="18" y="7.2" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="7.2" y="18" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="18" y="18" width="6.8" height="6.8" rx="1.8" fill="var(--tile-bg)"/><rect x="12.6" y="12.6" width="6.8" height="6.8" rx="1.5" transform="rotate(45 16 16)" fill="#34d399" stroke="var(--tile)" stroke-width="2.2"/></svg>';


export interface ShellInput {
  /** Plain text; escaped here. */
  title: string;
  /** Extra, already-escaped tags for `<head>` (e.g. Open Graph). */
  head?: string;
  tone: 'neutral' | 'warning' | 'danger';
  variant: 'error' | 'preview';
  /** The large faint number behind an error page. */
  statusBadge?: number;
  /** The inside of the card, already escaped. */
  card: string;
}

export function renderShell(input: ShellInput): string {
  const decoration = input.variant === 'error' ? `<div class="status" aria-hidden="true">${input.statusBadge ?? ''}</div>\n<div class="art">${ART}</div>\n` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(input.title)} · Rhea</title>
${input.head ?? ''}<script>${THEME_SCRIPT}</script>
<style>${STYLE}</style>
</head>
<body>
<main class="tone-${input.tone}${input.variant === 'preview' ? ' wide' : ''}">
${decoration}<div class="card">
${input.card}
</div>
<footer>${LOGO}<span>Rhea · private web utilities</span></footer>
</main>
</body>
</html>`;
}


