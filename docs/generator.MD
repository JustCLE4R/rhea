Read `AGENTS.md` and `docs/agent/03-tool-development.md` before writing code. Use `apps/web/src/tools/password-generator/` as your canonical reference.

Build the **Generators & Security Tools** category (all `executionMode: 'browser'`, `category: 'generators'`). Do NOT overwrite `password-generator` (already built in Phase 1). Use `crypto.getRandomValues` / `crypto.subtle` for all security-related randomness — NEVER `Math.random()`.

### Tools to Build (one isolated folder per slug under `apps/web/src/tools/`)
1. `passphrase-generator` — **Diceware Passphrase Generator**: Generate high-entropy memorable passphrases using an embedded curated wordlist, configurable word count (3–10), separator (`-`, `_`, space, `.`), capitalization, optional number suffix, and entropy calculation.
2. `uuid-generator` — **UUID / ULID / NanoID Generator**: Bulk generate (1–100) UUID v4 (`crypto.randomUUID`), time-ordered UUID v7, ULID, and custom-alphabet NanoIDs with uppercase/no-hyphen toggles and UUID validator/inspector tab.
3. `random-generator` — **Random Number & String Generator**: Cryptographically secure integer range generator (min/max, count, allow/disallow duplicates), custom charset random string/hex/Base64 token generator, and quick coin flip / dice roller.
4. `qr-code-tool` — **QR Code Generator & Scanner**: Tab 1: Generate SVG & PNG QR codes for URL/text, Wi-Fi credentials (`WIFI:T:...`), and vCard with error correction level (`L/M/Q/H`), size, and color controls (`qrcode`). Tab 2: Decode QR codes locally from uploaded image files (`jsqr` on Canvas).
5. `barcode-generator` — **Barcode Generator**: Generate downloadable SVG/PNG barcodes supporting Code128, EAN-13, UPC, Code39, and ITF with validation feedback, bar width/height, and text display toggle (`jsbarcode`).
6. `totp-authenticator` — **TOTP / 2FA Code Tester**: Accept a Base32 secret (or `otpauth://` URI), compute live RFC 6238 TOTP codes (SHA-1/SHA-256, 6 or 8 digits, 30s period) strictly using Web Crypto (`crypto.subtle`), with a live countdown progress ring.
7. `auth-header-generator` — **Basic Auth & API Key Generator**: Tab 1: Build and decode `Authorization: Basic <base64>` headers (UTF-8 safe). Tab 2: Generate prefixed API keys (e.g., `sk_live_...`), random hex/Base64URL secrets, and HMAC-SHA256 webhook signatures.
8. `mock-data-generator` — **Lorem Ipsum & Mock Data Generator**: Tab 1: Lorem Ipsum paragraphs/sentences/words. Tab 2: Structured mock records (names, emails, UUIDs, dates, booleans, prices) exported as JSON, CSV, or SQL `INSERT` statements using lightweight built-in datasets (no giant bundle).
9. `color-palette-generator` — **Color Picker, Converter & Palette Generator**: Convert live between HEX, RGB, HSL, HSV, and OKLCH; generate harmonious palettes (complementary, analogous, triadic, split-complementary, monochromatic, Tailwind-style 50–950 shade scale) with CSS variable export.
10. `wcag-contrast-checker` — **WCAG Color Contrast Checker**: Foreground/background color inputs with live text preview, exact WCAG 2.1 contrast ratio, AA/AAA pass-fail badges (normal text, large text, UI components), swap button, and auto-suggest nearest passing shade.
11. `css-visual-generator` — **CSS Gradient, Box Shadow & Border Radius Generator**: Three tabbed visual builders with interactive sliders, live preview box, and instant copyable raw CSS + Tailwind arbitrary class output.
12. `keypair-generator` — **Cryptographic Keypair Generator**: Generate RSA-OAEP / RSA-PSS (2048/4096-bit), ECDSA (P-256/P-384), and Ed25519 keypairs completely in the browser via `crypto.subtle.generateKey`, exporting SPKI Public Key and PKCS#8 Private Key as PEM with download buttons and clear "generated locally" indicator.

### Strict Rules
- Every tool folder MUST contain `meta.ts` (lightweight ONLY), `logic.ts` (pure TypeScript), `logic.test.ts` (Vitest tests — e.g., verify RFC 6238 TOTP test vectors, WCAG contrast math, UUID v7 monotonicity, Base32 decoding), and `index.tsx`.
- NEVER edit router, sidebar, dashboard, or registry files manually.
- NEVER import across tool folders.
- Keep all npm packages (`qrcode`, `jsqr`, `jsbarcode`) imported strictly inside their respective tool folders.
- Work in batches of 4 tools, running `pnpm typecheck` and `pnpm test` after each batch.
- At the end, run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build`, confirming each tool splits into its own lazy JS chunk.