Read `AGENTS.md` and `docs/agent/03-tool-development.md` before writing code. Use `apps/web/src/tools/json-formatter/` as your canonical reference.

Build the **Network & Sysadmin Calculators** category (all `executionMode: 'browser'`, `category: 'network'`). All tools run 100% locally via pure TypeScript math and parsers — zero external API calls.

### Tools to Build (one isolated folder per slug under `apps/web/src/tools/`)
1. `cidr-subnet-calculator` — **IPv4 / CIDR Subnet Calculator**: Accept `192.168.1.10/24` (or IP + subnet mask dropdown), compute network address, broadcast address, first/last usable host, total & usable host counts, subnet mask, wildcard mask, IP class, private/public RFC 1918 indicator, and binary representation; include a subnet splitter (split a `/24` into `/26`s, etc.).
2. `ipv6-converter` — **IPv6 Address Compressor & Expander**: Validate IPv6 addresses and CIDR prefixes, convert between fully expanded 32-hex-digit form and RFC 5952 compressed form, identify address scope (Loopback, Link-Local, Unique Local, Global Unicast, Multicast), and compute subnet prefix range using `BigInt`.
3. `chmod-calculator` — **Linux `chmod` Permissions Calculator**: Interactive 3x3 checkbox grid (Owner, Group, Public × Read, Write, Execute) plus optional Special Bits (`setuid`, `setgid`, `sticky bit`), synced bidirectionally with octal (`0755`, `644`), symbolic (`rwxr-xr-x`), and ready-to-copy `chmod` command presets (`600`, `644`, `755`, `775`).
4. `http-mime-reference` — **HTTP Status Code & MIME Type Reference**: Fast instant-search reference with category filters (`1xx`–`5xx` status codes with concise meaning & typical causes, plus common file extensions ↔ MIME types like `.webp`, `.wasm`, `.json`, `.pdf`, `.mp4`, `.svg`) and one-click copy.
5. `x509-cert-parser` — **X.509 PEM Certificate Parser**: Paste a `-----BEGIN CERTIFICATE-----` PEM block and parse ASN.1/DER locally (pure TypeScript ASN.1 parser or lightweight browser library like `@peculiar/x509`) to display Subject, Issuer, Serial Number, Valid From / Valid To (with days-remaining / expired badge), Subject Alternative Names (SANs), Signature Algorithm, and SHA-256 fingerprint.
6. `user-agent-parser` — **User-Agent Inspector**: Pre-fill with the current browser's `navigator.userAgent` (plus paste any custom UA string) and display parsed Browser name/version, Rendering Engine, OS/version, Device type, and CPU architecture cleanly.
7. `bandwidth-calculator` — **Bandwidth & File Transfer Time Calculator**: Enter file size (MB, GB, TB — decimal or binary) and link speed (Mbps, Gbps, MB/s) with optional protocol overhead slider (e.g., 5–10%), displaying exact estimated transfer duration plus a quick comparison table across common speeds (10 Mbps, 100 Mbps, 1 Gbps, 2.5 Gbps, 10 Gbps).

### Strict Rules
- Every tool folder MUST contain `meta.ts` (lightweight ONLY), `logic.ts` (pure TypeScript), `logic.test.ts` (thorough Vitest tests covering `/31` and `/32` CIDR edge cases, RFC 5952 IPv6 compression edge cases, special `chmod` bits, and valid/invalid PEM inputs), and `index.tsx`.
- NEVER edit router, sidebar, dashboard, or registry files manually.
- NEVER import across tool folders.
- Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` at the end and verify every tool splits into its own lazy JS chunk in `apps/web/dist/assets/`.