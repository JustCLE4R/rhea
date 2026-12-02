# 13 — Security & Privacy

Threat model and rules for a public, self-hosted tool site. Backend-specific hardening (shell
execution, uploads, SSRF, RFC 9457 errors) is binding in `04-backend-and-database.md` §4; the Media
Downloader's layered SSRF model (URL check + egress proxy) is in `17-media-downloader.md` §5. Network
exposure rules are in `05-deployment-and-infra.md`.

---

## 1. Privacy promise (product requirement)

- **Browser tools (`executionMode: 'browser'`) never send user input anywhere.** No `fetch` of user
  data, no third-party APIs, no analytics or telemetry, no remote fonts/CDNs. Everything is bundled
  and served from our origin.
- **Only preferences persist** (`localStorage['tools-preferences']`: favorites, recents, theme,
  sidebar). Tool inputs and outputs are never persisted, and never written to the URL unless they're
  explicitly bookmarkable *options* (not content).
- The UI may say "Runs locally in your browser" **only** for `browser` tools. That's
  `ExecutionModeBadge`'s job; keep `executionMode` honest.
- Server tools (Phase 4+) must say clearly that data is uploaded, and the backend deletes it after its TTL (`04` §3).

---

## 2. Threats & rules for browser tools

| Threat | Where it applies | Rule |
| --- | --- | --- |
| **XSS via rendered content** | Markdown preview, HTML/XML viewers, anything that renders user input as HTML | Never use `dangerouslySetInnerHTML` with unsanitized input. Sanitize with DOMPurify (imported inside the tool only). Prefer rendering text nodes. Previews of untrusted HTML go in a sandboxed `<iframe sandbox>` with `srcdoc`. |
| **Prototype pollution** | Parsing/merging user JSON, YAML, query strings | Build objects with `Object.fromEntries` / `Object.create(null)` / `Map`. Never deep-merge user objects into app objects. Test `__proto__` / `constructor` keys (see `sortKeysDeep`). |
| **ReDoS / main-thread freezes** | Regex tester, user-supplied patterns, huge inputs | Run user regexes and heavy loops in a Web Worker with a timeout (terminate it). Debounce or `useDeferredValue`. Cap input sizes with a clear message. |
| **Malicious files** | Image/PDF/file tools | Treat files as untrusted bytes. Check type by content (magic bytes) where it matters, not just the extension. Enforce `maxSizeBytes` in `FileDropzone`. Never execute or `eval` file content. Revoke object URLs after use. |
| **Weak randomness** | Passwords, tokens, UUIDs, salts | Only `crypto.getRandomValues` / `crypto.randomUUID`, with rejection sampling for ranges (`randomInt`). **Never `Math.random()`** for anything security-related. |
| **Misleading crypto claims** | Hash/JWT/encryption tools | Be precise: a JWT decoder does **not** verify signatures unless it actually does (say so in the UI). Use Web Crypto (`crypto.subtle`). Don't implement custom crypto primitives. Flag weak algorithms (MD5/SHA-1) as such. |
| **Clickjacking** | Whole site | `X-Frame-Options: SAMEORIGIN` (nginx). |
| **Code injection** | Anywhere | No `eval`, `new Function`, or dynamic `import()` of user strings. ESLint's `no-eval` / `no-implied-eval` come with `js.configs.recommended`. |
| **Tabnabbing / leaky links** | External links (if ever added) | `target="_blank"` + `rel="noopener noreferrer"`. |

---

## 3. Data at rest in the browser

- `localStorage` is readable by any script on our origin, which is why only non-sensitive preferences live there.
- Imported preference files are untrusted: size-capped (256 KB), JSON-parsed in `try/catch`,
  Zod-validated, and normalised (dedupe, caps) before use (`parsePreferencesFile`).
- Persisted state is re-validated on load (Zustand `merge` + Zod), so corrupted data is ignored, not trusted.
- Never store secrets, tokens, generated passwords, or tool inputs.

---

## 4. HTTP / transport hardening (gateway)

Implemented in `deploy/nginx.conf`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`,
`Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/microphone/geolocation off),
`Content-Security-Policy`, `server_tokens off`, 25 MB body cap. TLS terminates at Cloudflare; the origin
listens on `0.0.0.0:2222` (behind Cloudflare Tunnel in production).

**Active `Content-Security-Policy`** (enforced on `/`, `= /index.html`, `/assets/`, and `/api/`):
```
default-src 'self'; script-src 'self' 'sha256-7YgFRz8iddKjPXyS74wL1M3+wHbSWaCb0iXrg965xhU=';
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:;
media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob:;
object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'
```
(`style-src 'unsafe-inline'` is needed for Radix/sonner/CodeMirror inline styles; `data:` and `blob:`
are local in-memory browser schemes used by Canvas/SVG/PDF previews and workers.) The SHA-256 hash
changes whenever the inline theme script in `frontend/index.html` changes: regenerate it and update
`deploy/nginx.conf` in the same change.

---

## 5. Supply chain & dependencies

- Install only through pnpm (lockfile pinned, `--frozen-lockfile` in Docker). Review the diff of
  `pnpm-lock.yaml` for unexpected additions.
- Prefer small, maintained, widely used packages; check for install scripts and recent ownership
  changes before adding one. pnpm 12 blocks unapproved install scripts by default; don't blanket-approve.
- Don't add packages for trivial helpers you can write in a few lines (see `14` §3).
- When adding a dependency for one tool, import it only inside that tool (limits blast radius and bundle size).
- Periodically run `pnpm audit` and `pnpm outdated`; upgrade deliberately (`15` §5).

---

## 6. Secrets & configuration

- The frontend has **no secrets**: everything in the bundle is public. Never put API keys in
  frontend code or `import.meta.env` variables that ship to the browser.
- Backend secrets (Phase 4+) live in `backend/.env` (git-ignored; provide `backend/.env.example`),
  injected via compose `env_file`. `.gitignore` already ignores `.env` and `.env.*` (except `.env.example`).
- Never commit credentials, database dumps, or `.claude/settings.local.json`-style local configs.

---

## 7. Infrastructure invariants (never violate)

- Same origin for the SPA and the API; never a `backend.` sub-subdomain.
- Only the gateway publishes a host port (`0.0.0.0:2222`); `backend`, `worker`, and `redis` publish none.
- Never connect to, migrate, or modify the host's `minecraft` MySQL database. Use `tools_db` / `tools_user` only.
- Heavy or worker endpoints sit behind Cloudflare Access before they're exposed (Phase 5).
- Persistent public-content endpoints (URL Shortener creation/management, `/api/v1/url-shortener/*`) sit behind Cloudflare Access; the public `/s/*` redirects stay open but are rate-limited, `no-store` and `no-referrer` (`10` D33).

---

## 7b. Code execution and user-initiated requests (browser tools)

- User code (JavaScript Playground) never runs in the app origin: it runs in a Worker inside `/sandbox/js-runner.html`,
  framed with `sandbox="allow-scripts"` (opaque origin, no cookies/storage/DOM of the app) under a CSP with
  `connect-src 'none'` and no `unsafe-eval`; the runner enforces a time limit and output caps (`10` D28).
- The API Request Builder sends requests the user composes directly to the target API from
  `/sandbox/http-client.html` (opaque origin, `credentials: omit`, no referrer). This is the tool's purpose and is
  disclosed in its UI; nothing passes through Rhea servers. Browsers still enforce CORS.
- Secret Scanner and PII Detector run fully locally; findings are masked and nothing is stored.
- Test fixtures containing credential-shaped strings are assembled at runtime (string concatenation) so the
  repository never contains token-shaped literals that trip push protection.

## 8. Security review checklist (per change)

- [ ] No user input leaves the browser for `browser` tools; no new third-party requests.
- [ ] No `dangerouslySetInnerHTML` without sanitization; no `eval`/`new Function`.
- [ ] Untrusted input size-capped; heavy or regex work can't freeze the tab.
- [ ] Randomness from `crypto`; crypto claims accurate in the UI copy.
- [ ] No secrets in code; `.env` files not committed.
- [ ] New dependency justified, scoped to its tool, lockfile diff reviewed.
