import { Bot, Code2, FileText, Film, Globe, Image, ListChecks, Sparkles } from 'lucide-react';
import type { CategoryMeta, ToolCategory } from './types';

/** Display order of categories across the sidebar, dashboard pills, and search. */
export const categories: CategoryMeta[] = [
  {
    id: 'developer',
    name: 'Developer',
    description: 'Formatters, encoders, and inspectors for everyday coding work.',
    icon: Code2,
  },
  {
    id: 'productivity',
    name: 'Productivity',
    description: 'Text utilities, calculators, and converters.',
    icon: ListChecks,
  },
  {
    id: 'generators',
    name: 'Generators',
    description: 'Passwords, identifiers, colors, and other generated values.',
    icon: Sparkles,
  },
  {
    id: 'image',
    name: 'Image',
    description: 'Resize, convert, compress, and inspect images.',
    icon: Image,
  },
  {
    id: 'pdf',
    name: 'PDF',
    description: 'Merge, split, and convert PDF documents.',
    icon: FileText,
  },
  {
    id: 'media',
    name: 'Media',
    description: 'Audio and video conversion utilities.',
    icon: Film,
  },
  {
    id: 'network',
    name: 'Network',
    description: 'DNS, HTTP header, and SSL inspection.',
    icon: Globe,
  },
  {
    id: 'ai',
    name: 'AI',
    description: 'AI-assisted text and data utilities.',
    icon: Bot,
  },
];

export const categoryMap = new Map<ToolCategory, CategoryMeta>(
  categories.map((category) => [category.id, category]),
);

export function isToolCategory(id: string): id is ToolCategory {
  return categoryMap.has(id as ToolCategory);
}

export function getCategory(id: string): CategoryMeta | undefined {
  return isToolCategory(id) ? categoryMap.get(id) : undefined;
}
