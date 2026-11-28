import { describe, expect, it } from 'vitest';
import { categoryMap } from './categories';
import {
  categoryCounts,
  getToolById,
  getToolBySlug,
  getToolsByCategory,
  resolveToolIds,
  searchTools,
  toolRegistry,
} from './index';

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXECUTION_MODES = ['browser', 'server-sync', 'server-async'];

describe('tool registry integrity', () => {
  it('discovers at least one tool', () => {
    expect(toolRegistry.length).toBeGreaterThan(0);
  });

  it('has unique ids and slugs', () => {
    const ids = toolRegistry.map((tool) => tool.id);
    const slugs = toolRegistry.map((tool) => tool.slug);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it.each(toolRegistry.map((tool) => [tool.slug, tool] as const))('%s has valid metadata', (_slug, tool) => {
    expect(tool.slug).toMatch(KEBAB_CASE);
    expect(tool.id).toMatch(KEBAB_CASE);
    expect(categoryMap.has(tool.category)).toBe(true);
    expect(EXECUTION_MODES).toContain(tool.executionMode);
    expect(tool.name.trim()).not.toBe('');
    expect(tool.shortDescription.trim()).not.toBe('');
    expect(tool.description.trim()).not.toBe('');
    expect(tool.keywords.length).toBeGreaterThanOrEqual(2);
    expect(tool.keywords.every((keyword) => keyword.trim().length > 0)).toBe(true);
    // Icons are React components (function or forwardRef object).
    expect(['function', 'object']).toContain(typeof tool.icon);
    // The UI must be lazy so each tool ships as its own chunk.
    expect((tool.component as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.lazy'));
  });

  it('sorts tools by name', () => {
    const names = toolRegistry.map((tool) => tool.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it('registers each tool folder under its matching category and slug', () => {
    const entries = Object.entries(
      import.meta.glob<{ toolMeta: { slug: string; category: string } }>('../tools/*/*/meta.ts', {
        eager: true,
      }),
    );
    const folders = entries.map(([filePath]) => filePath.split('/').at(-2) ?? '');
    expect(folders.sort()).toEqual(toolRegistry.map((tool) => tool.slug).sort());

    for (const [filePath, mod] of entries) {
      const segments = filePath.split('/');
      const categoryDir = segments.at(-3) ?? '';
      const slugDir = segments.at(-2) ?? '';
      expect(slugDir).toBe(mod.toolMeta.slug);
      expect(categoryDir).toBe(mod.toolMeta.category);
    }
  });
});

describe('registry helpers', () => {
  const sample = toolRegistry[0];

  it('looks tools up by slug and id', () => {
    if (!sample) throw new Error('registry is empty');
    expect(getToolBySlug(sample.slug)).toBe(sample);
    expect(getToolById(sample.id)).toBe(sample);
    expect(getToolBySlug('definitely-not-a-tool')).toBeUndefined();
  });

  it('resolves stored ids in order and drops unknown ones', () => {
    if (!sample) throw new Error('registry is empty');
    expect(resolveToolIds(['ghost-tool', sample.id])).toEqual([sample]);
  });

  it('groups tools by category and counts them', () => {
    const total = categoryCounts.reduce((sum, category) => sum + category.count, 0);
    expect(total).toBe(toolRegistry.length);
    for (const category of categoryCounts) {
      expect(getToolsByCategory(category.id)).toHaveLength(category.count);
    }
  });

  it('searches name, description, category, and keywords (case-insensitive, all terms)', () => {
    expect(searchTools('')).toHaveLength(toolRegistry.length);
    expect(searchTools('   ')).toHaveLength(toolRegistry.length);
    expect(searchTools('zzz-no-match-zzz')).toEqual([]);
    if (!sample) return;
    expect(searchTools(sample.name.toUpperCase())).toContain(sample);
    expect(searchTools(sample.category)).toContain(sample);
    expect(searchTools(sample.keywords[0] ?? '')).toContain(sample);
    expect(searchTools(`${sample.category} zzz-no-match`)).not.toContain(sample);
  });
});
