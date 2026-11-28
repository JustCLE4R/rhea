import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';

export type ToolCategory =
  | 'developer'
  | 'productivity'
  | 'generators'
  | 'image'
  | 'pdf'
  | 'media'
  | 'network'
  | 'ai';

/**
 * - `browser`: runs entirely client-side; inputs never leave the device.
 * - `server-sync`: fast request/response call to the Phase 4 API.
 * - `server-async`: queued background job (Phase 5 workers).
 */
export type ExecutionMode = 'browser' | 'server-sync' | 'server-async';

export interface ToolDefinition {
  /** Unique stable ID (usually identical to slug). Persisted in favorites/recents. */
  id: string;
  /** URL segment: /tools/<slug> (kebab-case). */
  slug: string;
  /** Display name, e.g. "JSON Formatter & Validator". */
  name: string;
  /** One-line card summary (max ~90 chars). */
  shortDescription: string;
  /** Full description for the ToolPageShell header. */
  description: string;
  category: ToolCategory;
  /** Search synonyms for Cmd+K discovery. */
  keywords: string[];
  icon: LucideIcon;
  executionMode: ExecutionMode;
  /** Must be `lazy(() => import('./index'))` so each tool ships as its own chunk. */
  component: LazyExoticComponent<ComponentType>;
}

export interface CategoryMeta {
  id: ToolCategory;
  name: string;
  description: string;
  icon: LucideIcon;
}
