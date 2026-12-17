import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const backendRoot = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(backendRoot, 'package.json'), 'utf8'));

// Bundle workspace TypeScript packages (`@rhea/shared`) inline while keeping npm deps external.
const externalDeps = Object.keys(pkg.dependencies ?? {}).filter((dep) => dep !== '@rhea/shared');
// The browser agent runs in its own image, which installs its pinned `playwright-core` itself (a devDependency here, for types and tests).
externalDeps.push('playwright-core');

await build({
  absWorkingDir: backendRoot,
  // Three entrypoints from one codebase: the HTTP API, the background worker and the isolated browser agent.
  entryPoints: { server: 'src/server.ts', worker: 'src/worker.ts', 'browser-agent': 'src/browser-agent/agent.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: externalDeps,
});
