import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const backendRoot = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(backendRoot, 'package.json'), 'utf8'));

// Bundle workspace TypeScript packages (`@utilix/shared`) inline while keeping npm deps external.
const externalDeps = Object.keys(pkg.dependencies ?? {}).filter((dep) => dep !== '@utilix/shared');

await build({
  absWorkingDir: backendRoot,
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: externalDeps,
});
