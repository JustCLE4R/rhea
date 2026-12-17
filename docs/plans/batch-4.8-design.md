# Batch 4.8 design — Short links open a preview page first

> **Status:** written by Claude Code on 2026-12-17 from the owner's answers (D52). Accepted decisions: every link previews, Continue is a click, the preview image is shown through a proxy, the destination is fetched on visit with a ~1 h cache, previews and continues are counted separately.
> **Related:** D27 (same-origin SSRF-safe image proxy), D33 (URL Shortener), D41 (backward-compatible migrations), D52; [`deployment.md`](../design/deployment.md) §9; code: `backend/src/modules/url-shortener/` (`routes.ts`, `service.ts`, `repository.ts`, `error-page.ts`, `target-guard.ts`), `backend/src/infra/safe-fetch.ts`, `shared/src/url-shortener.ts`, `frontend/src/tools/network/url-shortener/`.
> **Live only after** Batch 4.5 (like the rest of the shortener: `URL_SHORTENER_ENABLED`, Cloudflare Access on management).

---

## 1. What a visitor gets

Opening `https://tools.yudistira.dev/s/<code>` shows a Rhea page (same look and theme as today's `/s/` error page) with:

1. **Where it goes:** the destination URL with its host emphasised; for an internationalised host, both the Unicode form and the `xn--` form; if the destination redirects, the **final** URL as well.
2. **What it is:** the page's title, description, site name and preview image, when the site provides them.
3. **Warnings** (§4), each a short plain sentence.
4. **Continue to site** (a normal link to `/s/<code>/go`) and a line saying it is fine to close the tab instead.

If the destination can't be previewed (blocks bots, needs JavaScript, timed out), the page shows the URL and the warnings only, and Continue still works, **unless** the destination is now blocked (§4, the one hard stop).

## 2. Routes (all under `/s/`, so nginx `location /s/` needs no change)

| Route | Answers | Counts |
| --- | --- | --- |
| `GET /s/:code` | `200` preview page (`text/html`) for every client. Unknown, deleted, expired: today's 404 / 410 pages and problem+json for non-HTML clients (unchanged) | `previewCount + 1` |
| `GET /s/:code/go` | `302` to the destination with today's headers (`Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Robots-Tag`). Refused with a themed page if the cached preview says the destination is **blocked** (§4) | `clickCount + 1` |
| `GET /s/:code/image` | The proxied preview image: bytes sniffed with `sniffImageType` (JPEG, PNG, WebP, GIF, AVIF; never SVG), `Cache-Control: private, max-age=3600`, `X-Content-Type-Options: nosniff`. `404` when there is none | — |
| `GET /s/*` (anything else, including `/s/:code/x`) | Today's 404 | — |

All three use the existing `redirect` rate limit (or a sibling limit with the same shape). Expiry and deletion apply to all three immediately. `/go` is a GET link, not a form: a form's cross-origin redirect would be blocked by `form-action`, and the page sets `form-action 'none'`.

## 3. Fetching the destination

- **Through `infra/safe-fetch.ts` only.** Vetted DNS pinned per connection, every redirect re-validated, default ports only. The helper needs two small, tested extensions:
  - it reports the **final URL** and the **redirect chain**;
  - a **truncate** mode that stops reading after N bytes and returns what it has, instead of failing with `too-large`. A preview needs only the `<head>`.
- **Request:** `GET`, `Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.1`, a plain bot User-Agent naming Rhea and the site, no cookies, no `Referer`. Timeout about 5 s, at most 5 redirects, the first 512 KiB of the body.
- **Parsing:**
  - Use a maintained HTML tokenizer (`htmlparser2` or `parse5`, the agent's call, recorded as a D-entry). Never a DOM that runs anything, and never regex over the whole page.
  - Read `<title>`, `meta[name=description]`, `og:title`, `og:description`, `og:image`, `og:site_name`, and the `twitter:` equivalents.
  - Decode by the declared charset (header, then `<meta charset>`), defaulting to UTF-8.
  - Only `text/html` and `application/xhtml+xml` are parsed. Any other type is reported as what it is (§4).
- **Value hygiene (pure functions, tested):**
  - decode entities;
  - strip control characters and **bidi overrides** (U+202A–202E, U+2066–2069), which can disguise a URL;
  - collapse whitespace;
  - cap lengths (title 200, description 500, site name 100 characters).
  - Everything is HTML-escaped on output.
  - `og:image` is resolved against the final URL and kept only if it is `http(s)`.
- **The image:** fetched with `safeFetch` (cap 1 MiB, timeout 5 s), kept only if `sniffImageType` recognises it.
- **Cache:**
  - **Store:** an in-process cache keyed by the link's target URL, holding the parsed preview and the image bytes.
  - **Lifetime:** about 60 min for a successful preview and about 5 min for a failure, so an outage recovers quickly.
  - **Size:** bounded by entry count, with the image bytes bounded separately (for example 64 images), so memory stays small on the home server.
  - **Bursts:** concurrent visits share one in-flight fetch (single-flight).
- **Kill switch:** `URL_SHORTENER_PREVIEW_FETCH` (default `true`). When `false`, no outbound fetch happens; the page shows the URL and the URL-only warnings. This is for operations, not a per-link setting (D52).

## 4. Warnings (pure function over the URL and the fetch outcome)

| Warning | When |
| --- | --- |
| Not encrypted | The destination (or the final URL) is `http:` |
| Raw IP address | The host is an IPv4/IPv6 literal |
| International domain | The host contains `xn--` labels (show Unicode and ASCII forms); stronger wording when one label mixes scripts (Latin with Cyrillic/Greek) |
| Goes somewhere else | The final host differs from the destination's host |
| Another link shortener | The destination host is on a short list (for example `bit.ly`, `t.co`, `tinyurl.com`, `is.gd`, `ow.ly`, `s.id`, `cutt.ly`, `rb.gy`, `shorturl.at`, `rebrand.ly`); the list lives in one constant |
| File download | `Content-Disposition: attachment`, a non-HTML type such as `application/octet-stream`, `application/vnd.android.package-archive`, `application/x-msdownload` or archives, or a risky extension in the final path (`.exe`, `.msi`, `.apk`, `.dmg`, `.bat`, `.cmd`, `.scr`, `.js`, `.vbs`, `.jar`, `.zip`, `.rar`, `.7z`, `.iso`) |
| Couldn't check | Timeout, network error, an HTTP 4xx/5xx (state the status), or the preview fetch is switched off |
| **Blocked (hard stop)** | The destination **now** resolves to a non-public address (DNS changed after creation) or fails the target guard. The page says so, shows no Continue, and `/go` refuses with the same message. This protects visitors' home networks (routers and the like) |

## 5. The page

- Built on the existing page shell in `error-page.ts` (same `STYLE` and theme script). Split it into a shared shell plus the error and preview bodies, so both keep the hashed CSP.
- **CSP:** today's `SHORT_LINK_PAGE_CSP` plus `img-src 'self'`. Still no `unsafe-inline`, `form-action 'none'` and `frame-ancestors 'none'`.
- **Head tags for chat unfurls:** the page repeats the destination's sanitised `og:title`, `og:description`, and `og:image` pointing at the absolute `/s/<code>/image`. The absolute origin comes from configuration (the first `URL_SHORTENER_SITE_HOSTS` entry with `https://`), never from the request's `Host` header. Plus `<meta name="robots" content="noindex, nofollow">`, and `X-Robots-Tag` as today.
- **Accessibility:**
  - one `h1` ("You're about to visit …");
  - the warnings as a list with `role="alert"` only for the hard stop;
  - Continue is a real link with visible focus;
  - the image has `alt` text from the title, or is empty if decorative;
  - works in light and dark mode and at 320 px wide.

## 6. Data and contract

- **Migration:** add `previewCount Int @default(0)` to `ShortLink` (`short_links.previewCount`). It is additive only, so it is backward-compatible (D41). Don't edit a shipped migration.
- **Repository:** `incrementPreviews(code)`, atomic like `incrementClicks`. `resolveRedirect` is split into `getPreview` (counts a preview) and `resolveContinue` (counts a click). The in-memory test repository mirrors both.
- **`@rhea/shared`:**
  - `shortLinkSchema` gains `previewCount`;
  - `clickCount`'s meaning changes to "visitors who continued" (document it in the schema comment);
  - a new problem code for the blocked case, if the agent adds one (for example `LINK_BLOCKED`).
- **Frontend (`network/url-shortener`):** the link stats show **Previews** and **Continued** side by side; the creation panel says visitors see a preview page first.

## 7. Tests that must exist

- **Pure:** value hygiene (bidi, control characters, entities, caps), the warnings table (each row, plus combinations), Unicode/punycode display and mixed-script detection, `og:image` resolution, charset choice.
- **`safe-fetch`:** final URL and chain reported; truncate mode; the existing guarantees unchanged (private address refused, redirect into a private address refused).
- **Routes (`buildApp` + `inject`, a loopback fixture server via the existing `isAllowedAddress` test hook):**
  - the preview page for a normal HTML page with OG tags;
  - a page with no metadata;
  - a non-HTML download;
  - a redirect to another host;
  - a timeout;
  - a target now resolving to a private address (no Continue; `/go` refuses);
  - expired and unknown codes on all three routes;
  - `previewCount` and `clickCount` each incremented only by their own route;
  - the image route refusing SVG and oversize;
  - the cache hit (one upstream request for two visits) and single-flight;
  - the CSP header and escaping (a title containing `<script>` comes out inert);
  - the kill switch off (no outbound request).

## 8. Out of scope

Reputation services (Google Safe Browsing and similar), favicons, screenshots of the destination, per-link preview settings, and a direct-redirect mode (D52 point 1).
