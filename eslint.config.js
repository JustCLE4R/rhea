// @ts-check
/**
 * Root ESLint flat config for the whole monorepo. Run `pnpm lint` from the repo root.
 * Sections: repo-wide JS/TS rules → shared/ → frontend/ (React + tool isolation).
 */
import path from 'node:path';
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import toolBoundaries from './eslint-rules/tool-boundaries.js';

const FRONTEND_SRC = path.resolve(import.meta.dirname, 'frontend/src');

export default defineConfig([
  globalIgnores(['**/dist', '**/node_modules', '**/coverage', '**/.vite', 'backend/src/generated']),

  // ---------------------------------------------------------------------------
  // Repo-wide
  // ---------------------------------------------------------------------------
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },

  // Static sandbox pages served from frontend/public (plain browser + worker scripts, not bundled).
  {
    files: ['frontend/public/sandbox/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.worker }, sourceType: 'script' },
  },

  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.strict, tseslint.configs.stylistic],
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // shared/: framework-agnostic contracts used by frontend and the future backend
  // ---------------------------------------------------------------------------
  {
    files: ['shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', 'react/*', '@/*', '@utilix/frontend', '@utilix/backend'],
              message: '@utilix/shared must stay framework-agnostic and must not depend on apps.',
            },
          ],
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // backend/: Fastify API & worker (Node-only; never imports React or frontend/)
  // ---------------------------------------------------------------------------
  {
    files: ['backend/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react-dom',
                'react/*',
                '@/*',
                '@utilix/frontend',
                '../frontend/*',
                '../../frontend/*',
                '../../../frontend/*',
              ],
              message:
                '@utilix/backend must never import React or frontend code. Share contracts through @utilix/shared.',
            },
          ],
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // frontend/
  // ---------------------------------------------------------------------------
  {
    files: ['frontend/src/**/*.{ts,tsx}', 'frontend/vite.config.ts'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
    plugins: { local: toolBoundaries },
    rules: {
      // Tool isolation: no cross-tool imports, lightweight meta.ts, pure logic.ts,
      // and no shell -> tool imports. See eslint-rules/tool-boundaries.js.
      'local/tool-boundaries': ['error', { srcDir: FRONTEND_SRC }],
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  // Belt-and-braces: block the `@/tools/*` alias everywhere, even if the custom rule is disabled.
  {
    files: ['frontend/src/**/*.{ts,tsx}'],
    ignores: ['frontend/src/registry/index.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/tools', '@/tools/*', '@/tools/**'],
              message:
                'Never import tool modules via @/tools. Tools are auto-registered by src/registry/index.ts and must stay isolated.',
            },
            {
              group: ['@utilix/backend', '../backend/*', '../../backend/*', '../../../backend/*'],
              message:
                '@utilix/frontend must never import backend code. Share contracts through @utilix/shared.',
            },
          ],
        },
      ],
    },
  },

  // shadcn/ui primitives are generated code: keep them close to upstream.
  {
    files: ['frontend/src/components/ui/**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
]);
