/// <reference types="vitest/config" />
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
