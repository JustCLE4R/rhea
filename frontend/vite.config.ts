/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Self-hosted OCR engine files (D36). tesseract.js would otherwise fetch its worker, WASM core and
 * language data from a CDN. They live in lockfile-pinned npm packages instead and are published
 * under `/ocr/<id>/`, where `<id>` is a hash of the four package versions. Upgrading any of them
 * changes the path, so `deploy/nginx.conf` can cache `/ocr/` forever without ever serving stale files.
 *
 * - `pnpm dev`: served straight from `node_modules` (a fixed whitelist of files, never a free path).
 * - `pnpm build`: copied into `dist/ocr/<id>/`. No binaries are committed to git.
 * - `__OCR_BASE__` is injected as `/ocr/<id>/`, so the tool and the files can never disagree.
 *
 * Only the LSTM engine is published (the tool never uses the legacy one), in its three CPU variants
 * (plain, SIMD, relaxed SIMD); the worker picks one by feature detection.
 */
function ocrAssets(): Plugin {
  const requireFromHere = createRequire(path.join(import.meta.dirname, 'package.json'));
  const packageDir = (name: string) => path.dirname(requireFromHere.resolve(`${name}/package.json`));
  const versionOf = (name: string) =>
    (JSON.parse(fs.readFileSync(path.join(packageDir(name), 'package.json'), 'utf8')) as { version: string }).version;

  const packages = ['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/eng', '@tesseract.js-data/ind'];
  const id = createHash('sha256')
    .update(packages.map((name) => `${name}@${versionOf(name)}`).join('|'))
    .digest('hex')
    .slice(0, 10);
  const base = `/ocr/${id}/`;

  const engine = packageDir('tesseract.js');
  const core = packageDir('tesseract.js-core');
  // `4.0.0_best_int` is the LSTM-only "best" model: 2.9 MB (English) and 1.2 MB (Indonesian) instead of
  // the 10.9 MB and 3.8 MB of the legacy+LSTM files.
  const lang = (code: string) => path.join(packageDir(`@tesseract.js-data/${code}`), '4.0.0_best_int', `${code}.traineddata.gz`);
  const files = new Map<string, string>([
    ['worker.min.js', path.join(engine, 'dist', 'worker.min.js')],
    ['worker.min.js.LICENSE.txt', path.join(engine, 'dist', 'worker.min.js.LICENSE.txt')],
    ['core/tesseract-core-lstm.wasm.js', path.join(core, 'tesseract-core-lstm.wasm.js')],
    ['core/tesseract-core-simd-lstm.wasm.js', path.join(core, 'tesseract-core-simd-lstm.wasm.js')],
    ['core/tesseract-core-relaxedsimd-lstm.wasm.js', path.join(core, 'tesseract-core-relaxedsimd-lstm.wasm.js')],
    ['core/LICENSE', path.join(core, 'LICENSE')],
    ['lang/eng.traineddata.gz', lang('eng')],
    ['lang/ind.traineddata.gz', lang('ind')],
  ]);
  for (const source of files.values()) {
    if (!fs.existsSync(source)) {
      throw new Error(`OCR asset missing: ${source}. Run "pnpm install" (tesseract.js and its data packages).`);
    }
  }

  const contentType = (name: string) =>
    name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.gz') ? 'application/gzip' : 'text/plain; charset=utf-8';
  let outDir = '';

  return {
    name: 'rhea:ocr-assets',
    config: () => ({ define: { __OCR_BASE__: JSON.stringify(base) } }),
    configResolved(resolved) {
      outDir = path.resolve(resolved.root, resolved.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(base.slice(0, -1), (req, res, next) => {
        let name: string;
        try {
          name = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/').replace(/^\//, '');
        } catch {
          next();
          return;
        }
        const source = files.get(name);
        if (!source) {
          next();
          return;
        }
        res.setHeader('Content-Type', contentType(name));
        res.setHeader('Content-Length', fs.statSync(source).size);
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(source).pipe(res);
      });
    },
    writeBundle() {
      for (const [name, source] of files) {
        const target = path.join(outDir, 'ocr', id, name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), ocrAssets()],
  // Dev only: Vite's dependency scan does not follow `new Worker(new URL(...))`, so npm packages
  // imported only from Web Workers are discovered late, re-optimized, and the worker then requests a
  // stale `?v=` hash (HTTP 504 "Outdated Optimize Dep") and fails to load. Pre-bundle them up front.
  optimizeDeps: {
    include: ['imagetracerjs'],
  },
  server: {
    proxy: {
      '/api': {
        // `pnpm dev` on the host → local API; the dev container (deploy/docker-compose.dev.yml) sets http://backend:3000.
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      // URL Shortener redirects (nginx `location /s/` in production). Prefix match: `/s/` never
      // matches `/src/` or `/sandbox/`.
      '/s/': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    target: 'es2023',
    rolldownOptions: {
      output: {
        // Manual vendor splitting for long-term caching of the framework core.
        //
        // ONLY add packages that are always needed by the app shell. A group pulls
        // every matching module into one eagerly-preloaded chunk, so a broad group
        // (e.g. all of `radix-ui` or `node_modules`) would drag tool-only code such
        // as Slider/Select (or future pdf-lib, codemirror, ...) into the dashboard.
        // Everything else is left to Rolldown's default splitting: shell code stays
        // in the entry chunk, tool-only deps go into lazy chunks shared by tools.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-router',
              test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    restoreMocks: true,
  },
});
