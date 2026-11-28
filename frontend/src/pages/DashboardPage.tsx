import { useNavigate, useSearch } from '@tanstack/react-router';
import { Clock, Cloud, Laptop, type LucideIcon, SearchX, Star, X } from 'lucide-react';
import { useEffect } from 'react';
import type { ExecutionFilter } from '@/app/router';
import { EmptyState } from '@/components/catalog/EmptyState';
import { ToolGrid } from '@/components/catalog/ToolCard';
import { ToolChipRow } from '@/components/catalog/ToolChipRow';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SITE_NAME } from '@/lib/site';
import { cn } from '@/lib/utils';
import { categoryCounts, resolveToolIds, searchTools, toolRegistry } from '@/registry';
import type { ExecutionMode, ToolCategory } from '@/registry/types';
import { usePreferences } from '@/store/preferences';

const EXECUTION_FILTERS: readonly {
  id: ExecutionFilter;
  label: string;
  icon: LucideIcon;
  matches: (mode: ExecutionMode) => boolean;
}[] = [
  {
    id: 'local',
    label: 'Local',
    icon: Laptop,
    matches: (executionMode) => executionMode === 'browser',
  },
  {
    id: 'server',
    label: 'Server',
    icon: Cloud,
    matches: (executionMode) =>
      executionMode === 'server-sync' || executionMode === 'server-async',
  },
];

function FilterPill({
  active,
  label,
  count,
  icon: Icon,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  icon?: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground',
      )}
    >
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {label}
      <span className={cn('tabular-nums', active ? 'opacity-80' : 'opacity-60')}>{count}</span>
    </button>
  );
}

export function DashboardPage() {
  const { q = '', category, mode } = useSearch({ from: '/' });
  const navigate = useNavigate({ from: '/' });
  const favoriteIds = usePreferences((state) => state.favorites);
  const recentIds = usePreferences((state) => state.recentTools);
  const clearRecentTools = usePreferences((state) => state.clearRecentTools);

  useEffect(() => {
    document.title = SITE_NAME;
  }, []);

  function updateSearch(next: {
    q?: string;
    category?: ToolCategory | undefined;
    mode?: ExecutionFilter | undefined;
  }) {
    const nextQuery = 'q' in next ? next.q : q;
    const nextCategory = 'category' in next ? next.category : category;
    const nextMode = 'mode' in next ? next.mode : mode;
    void navigate({
      to: '/',
      search: {
        q: nextQuery || undefined,
        category: nextCategory,
        mode: nextMode,
      },
      replace: true,
    });
  }

  const favorites = resolveToolIds(favoriteIds);
  const recents = resolveToolIds(recentIds);
  const searched = searchTools(q);
  const activeModeFilter = EXECUTION_FILTERS.find((item) => item.id === mode);
  const modeFiltered = activeModeFilter
    ? searched.filter((tool) => activeModeFilter.matches(tool.executionMode))
    : searched;
  const categoryFiltered = category
    ? searched.filter((tool) => tool.category === category)
    : searched;
  const visible = category
    ? modeFiltered.filter((tool) => tool.category === category)
    : modeFiltered;
  const pills = categoryCounts.filter((item) => item.count > 0);
  const isFiltering = q.trim().length > 0 || category !== undefined || mode !== undefined;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">All tools</h1>
          <p className="text-sm text-muted-foreground">
            {toolRegistry.length} utilities. Most run entirely in your browser.
          </p>
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Input
            type="search"
            value={q}
            onChange={(event) => updateSearch({ q: event.target.value })}
            placeholder="Filter tools…"
            aria-label="Filter tools"
            className="h-8 pr-8"
          />
          {q && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="absolute top-1/2 right-1.5 -translate-y-1/2"
              onClick={() => updateSearch({ q: '' })}
              aria-label="Clear filter"
            >
              <X aria-hidden />
            </Button>
          )}
        </div>
      </header>

      {!isFiltering && (favorites.length > 0 || recents.length > 0) && (
        <div className="flex flex-col gap-5">
          <ToolChipRow title="Favorites" icon={Star} tools={favorites} />
          <ToolChipRow
            title="Recently used"
            icon={Clock}
            tools={recents}
            action={
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs text-muted-foreground"
                onClick={clearRecentTools}
              >
                Clear
              </Button>
            }
          />
        </div>
      )}

      <section className="flex flex-col gap-4" aria-label="Tools">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
            <FilterPill
              label="All"
              count={modeFiltered.length}
              active={category === undefined}
              onClick={() => updateSearch({ category: undefined })}
            />
            {pills.map((item) => (
              <FilterPill
                key={item.id}
                label={item.name}
                count={modeFiltered.filter((tool) => tool.category === item.id).length}
                active={category === item.id}
                onClick={() => updateSearch({ category: category === item.id ? undefined : item.id })}
              />
            ))}
          </div>

          <span className="mx-1 hidden h-4 w-px bg-border sm:inline-block" aria-hidden />

          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by execution mode">
            {EXECUTION_FILTERS.map((item) => (
              <FilterPill
                key={item.id}
                icon={item.icon}
                label={item.label}
                count={categoryFiltered.filter((tool) => item.matches(tool.executionMode)).length}
                active={mode === item.id}
                onClick={() => updateSearch({ mode: mode === item.id ? undefined : item.id })}
              />
            ))}
          </div>
        </div>

        {visible.length > 0 ? (
          <ToolGrid tools={visible} />
        ) : (
          <EmptyState
            icon={SearchX}
            title="No matching tools"
            description={
              q
                ? `Nothing matches "${q}".`
                : mode === 'server'
                  ? 'No server-processed tools match the current filters yet.'
                  : mode === 'local'
                    ? 'No local browser tools match the current filters.'
                    : 'No tools in this category yet.'
            }
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void navigate({ search: {}, replace: true })}
              >
                Clear filters
              </Button>
            }
          />
        )}
      </section>
    </div>
  );
}
