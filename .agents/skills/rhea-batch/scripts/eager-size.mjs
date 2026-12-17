#!/usr/bin/env node
// Measures Rhea's eager JS: the gzip size of every JS file that frontend/dist/index.html loads
// (entry script + modulepreloads), as defined in docs/design/performance-and-dependencies.md §1–§3.
//
// Usage (from the repo root, after `pnpm build`):
//   node .claude/skills/rhea-batch/scripts/eager-size.mjs            # table + total
//   node .claude/skills/rhea-batch/scripts/eager-size.mjs --budget 220   # exit 1 if over budget (kB)
//
// kB = 1,000 bytes, gzip at zlib's default level, as in the §1 re-measurement.
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

const dist = path.resolve('frontend/dist');
const indexHtml = path.join(dist, 'index.html');
if (!existsSync(indexHtml)) {
  console.error('frontend/dist/index.html not found. Run `pnpm build` first, from the repo root.');
  process.exit(2);
}

const html = readFileSync(indexHtml, 'utf8');
const files = [...new Set([...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]))];
if (files.length === 0) {
  console.error('No eager JS found in index.html; the build output format may have changed.');
  process.exit(2);
}

const rows = files
  .map((f) => {
    const buf = readFileSync(path.join(dist, f));
    return { file: f, raw: buf.length, gzip: gzipSync(buf).length };
  })
  .sort((a, b) => b.gzip - a.gzip);

const kb = (n) => (n / 1000).toFixed(1).padStart(7);
console.log('   gzip kB    raw kB  file');
for (const r of rows) console.log(`${kb(r.gzip)}   ${kb(r.raw)}  ${r.file}`);
const total = rows.reduce((s, r) => s + r.gzip, 0);
console.log(`${kb(total)}             EAGER JS TOTAL (${rows.length} files)`);

const i = process.argv.indexOf('--budget');
if (i !== -1) {
  const budget = Number(process.argv[i + 1]);
  if (!Number.isFinite(budget)) {
    console.error('--budget needs a number in kB, e.g. --budget 220');
    process.exit(2);
  }
  if (total / 1000 > budget) {
    console.log(`OVER BUDGET: ${(total / 1000).toFixed(1)} kB > ${budget} kB`);
    process.exit(1);
  }
  console.log(`within budget: ${(total / 1000).toFixed(1)} kB <= ${budget} kB`);
}
