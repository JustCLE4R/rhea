import { categories } from './categories';
import type { CategoryMeta, ToolCategory, ToolDefinition } from './types';

interface ToolMetaModule {
  toolMeta: ToolDefinition;
}

/**
 * Zero-touch auto-registration. Every `src/tools/<category>/<slug>/meta.ts` is
 * discovered at build time. Only the lightweight metadata is bundled eagerly;
 * each tool's UI is referenced through `lazy()` and ships as its own chunk.
 *
 * NEVER list tools manually in this file.
 */
const modules = import.meta.glob<ToolMetaModule>('../tools/*/*/meta.ts', {
  eager: true,
});

export const toolRegistry: ToolDefinition[] = Object.values(modules)
  .map((mod) => mod.toolMeta)
  .sort((a, b) => a.name.localeCompare(b.name));

export const toolMap = new Map<string, ToolDefinition>(
  toolRegistry.map((tool) => [tool.slug, tool]),
);

const toolIdMap = new Map<string, ToolDefinition>(toolRegistry.map((tool) => [tool.id, tool]));

export function getToolBySlug(slug: string): ToolDefinition | undefined {
  return toolMap.get(slug);
}

export function getToolById(id: string): ToolDefinition | undefined {
  return toolIdMap.get(id);
}

/** Resolves stored tool IDs (favorites, recents) in order, dropping tools that no longer exist. */
export function resolveToolIds(ids: readonly string[]): ToolDefinition[] {
  return ids.flatMap((id) => {
    const tool = toolIdMap.get(id);
    return tool ? [tool] : [];
  });
}

export function getToolsByCategory(category: ToolCategory): ToolDefinition[] {
  return toolRegistry.filter((tool) => tool.category === category);
}

export interface CategoryWithCount extends CategoryMeta {
  count: number;
}

/** All categories in display order, annotated with their tool counts. */
export const categoryCounts: CategoryWithCount[] = categories.map((category) => ({
  ...category,
  count: toolRegistry.filter((tool) => tool.category === category.id).length,
}));

function buildHaystack(tool: ToolDefinition): string {
  return [tool.name, tool.shortDescription, tool.description, tool.category, ...tool.keywords]
    .join(' ')
    .toLowerCase();
}

/**
 * Case-insensitive search over name, descriptions, category, and keywords.
 * Every whitespace-separated term must match, so "json valid" finds the JSON validator.
 */
export function searchTools(
  query: string,
  tools: readonly ToolDefinition[] = toolRegistry,
): ToolDefinition[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...tools];
  return tools.filter((tool) => {
    const haystack = buildHaystack(tool);
    return terms.every((term) => haystack.includes(term));
  });
}
