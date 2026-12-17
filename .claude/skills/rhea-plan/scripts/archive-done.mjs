#!/usr/bin/env node
// Keep docs/plan.md short: move every finished batch except the most recent one into
// docs/plans/done-batches.md, leaving a one-line entry with a `details` link in plan.md.
// Ported from the Vanth repo's vanth-plan skill (D34).
//
// Usage (from anywhere):
//   node .claude/skills/rhea-plan/scripts/archive-done.mjs            # do it
//   node .claude/skills/rhea-plan/scripts/archive-done.mjs --dry-run  # show what would move
//   node .claude/skills/rhea-plan/scripts/archive-done.mjs --root <dir>  # run on a copy (for testing)
//
// Batches are lines like `- [x] **Batch 4.4 — …**` (ids may be numeric, `4.10`, or named, `P.1`).
// The section a batch sits under (`### Phase 4: …`, `### Platform follow-ups …`) becomes its
// `## …` section in the archive.
//
// Safe to run repeatedly: batches already archived (one-liners with a `details` link) are skipped.
// After writing, it checks that every non-blank line of the old plan.md still exists in
// plan.md or the archive, and restores both files if anything went missing.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootArg = process.argv.indexOf('--root');
const root =
  rootArg !== -1
    ? resolve(process.argv[rootArg + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const planPath = resolve(root, 'docs/plan.md');
const archivePath = resolve(root, 'docs/plans/done-batches.md');
const dryRun = process.argv.includes('--dry-run');

if (!existsSync(planPath)) {
  console.error(`No plan at ${planPath}.`);
  process.exit(2);
}

const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const planBefore = read(planPath);
const archiveBefore = existsSync(archivePath)
  ? read(archivePath)
  : [
      '# Rhea — Finished batches (archive)',
      '',
      '> Full text of finished batches, moved out of [`docs/plan.md`](../plan.md) to keep it short. `plan.md` keeps one line per finished batch plus the most recent finished batch in full. Nothing here is edited after archiving; later changes are recorded in [`docs/decisions.md`](../decisions.md).',
      '',
    ].join('\n');

const lines = planBefore.split('\n');
const isBatchStart = (l) => /^- \[[ x]\] \*\*Batch /.test(l);
const isArchivedLine = (l) => l.includes('](plans/done-batches.md#');
const idOf = (l) => l.match(/\*\*Batch ([0-9A-Z][0-9A-Z.]*?)(?=[ *—]|$)/)?.[1];
const slug = (id) => `batch-${id.replace(/\./g, '').toLowerCase()}`;
// Moved text goes from docs/ to docs/plans/, so relative links need one more `../`
// (and links into plans/ lose that prefix). Absolute, anchor-only and scheme links stay.
const relink = (line) =>
  line.replace(/\]\(([^)\s]+)\)/g, (m, target) => {
    if (/^([a-z]+:|#|\/)/i.test(target)) return m;
    if (target.startsWith('plans/')) return `](${target.slice('plans/'.length)})`;
    return `](../${target})`;
  });

// Find batch blocks: start line until the next batch, rule, heading, or archive section.
const blocks = [];
let section = '';
for (let i = 0; i < lines.length; i += 1) {
  if (lines[i].startsWith('### ')) section = lines[i].replace(/^### /, '');
  if (lines[i].startsWith('## ') && /archive|^## Later/i.test(lines[i])) break;
  if (!isBatchStart(lines[i])) continue;
  let end = i + 1;
  while (
    end < lines.length &&
    !isBatchStart(lines[end]) &&
    !/^---\s*$/.test(lines[end]) &&
    !lines[end].startsWith('#')
  ) {
    end += 1;
  }
  while (end > i + 1 && lines[end - 1].trim() === '') end -= 1;
  const id = idOf(lines[i]);
  if (!id) {
    console.error(`Can't read a batch id on plan.md line ${i + 1}: ${lines[i]}`);
    process.exit(2);
  }
  blocks.push({
    start: i,
    end,
    section,
    id,
    done: lines[i].startsWith('- [x]'),
    archived: isArchivedLine(lines[i]),
  });
  i = end - 1;
}

const doneFull = blocks.filter((b) => b.done && !b.archived);
const keep = doneFull[doneFull.length - 1];
const toMove = doneFull.filter((b) => b !== keep);

if (toMove.length === 0) {
  console.log(`Nothing to archive. Kept in full: ${keep ? `Batch ${keep.id}` : 'none'}.`);
  process.exit(0);
}

console.log(`Archiving: ${toMove.map((b) => `Batch ${b.id}`).join(', ')}`);
console.log(`Kept in full: Batch ${keep.id}`);
if (dryRun) process.exit(0);

// Build the new plan.md.
const moveByStart = new Map(toMove.map((b) => [b.start, b]));
const newPlan = [];
for (let i = 0; i < lines.length; i += 1) {
  const b = moveByStart.get(i);
  if (!b) {
    newPlan.push(lines[i]);
    continue;
  }
  newPlan.push(`${lines[i]} · [details](plans/done-batches.md#${slug(b.id)})`);
  i = b.end - 1;
  // Drop blank lines between consecutive one-liners.
  while (i + 1 < lines.length && lines[i + 1].trim() === '' && isBatchStart(lines[i + 2] ?? '')) i += 1;
}

// Insert each moved batch at the end of its section in the archive.
let archive = archiveBefore.replace(/\n+$/, '\n');
for (const b of toMove) {
  const body = [
    `### Batch ${b.id}`,
    '',
    relink(lines[b.start].replace(/^- \[x\] /, '')),
    ...lines.slice(b.start + 1, b.end).map(relink),
    '',
  ].join('\n');
  const heading = `## ${b.section}`;
  const hIdx = archive.indexOf(`\n${heading}\n`);
  if (hIdx === -1) {
    archive = `${archive.replace(/\n*$/, '\n\n')}---\n\n${heading}\n\n${body}\n`;
  } else {
    const after = hIdx + heading.length + 2;
    const nextRule = archive.indexOf('\n---\n', after);
    const at = nextRule === -1 ? archive.length : nextRule + 1;
    archive = `${archive.slice(0, at).replace(/\n*$/, '\n\n')}${body}\n${archive.slice(at)}`;
  }
}
archive = `${archive.replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '')}\n`;

const planAfter = newPlan.join('\n');
writeFileSync(planPath, planAfter);
writeFileSync(archivePath, archive);

// Integrity check: no line of the old plan may disappear (a moved line may have relinked links).
const combined = `${planAfter}\n${archive}`;
const missing = planBefore
  .split('\n')
  .filter((l) => l.trim())
  .filter((l) => {
    const text = l.replace(/^- \[x\] /, '').trim();
    return !combined.includes(text) && !combined.includes(relink(text));
  });
if (missing.length > 0) {
  writeFileSync(planPath, planBefore);
  writeFileSync(archivePath, archiveBefore);
  console.error(`Aborted and restored: ${missing.length} line(s) would be lost, e.g.\n${missing.slice(0, 3).join('\n')}`);
  process.exit(1);
}
console.log(`Done. plan.md: ${planBefore.split('\n').length} → ${planAfter.split('\n').length} lines. Integrity check passed.`);
