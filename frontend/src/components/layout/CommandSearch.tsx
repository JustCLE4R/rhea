import { useNavigate } from '@tanstack/react-router';
import { Clock, LayoutGrid, Star } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { ExecutionModeBadge } from '@/components/tool-kit/ExecutionModeBadge';
import { categoryCounts, resolveToolIds, toolRegistry } from '@/registry';
import { getCategory } from '@/registry/categories';
import type { ToolDefinition } from '@/registry/types';
import { usePreferences } from '@/store/preferences';

export interface CommandSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Search terms cmdk matches against, in addition to the item value. */
function toolKeywords(tool: ToolDefinition): string[] {
  return [
    tool.name,
    tool.shortDescription,
    tool.description,
    tool.category,
    getCategory(tool.category)?.name ?? '',
    ...tool.keywords,
  ];
}

export function CommandSearch({ open, onOpenChange }: CommandSearchProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const favoriteIds = usePreferences((state) => state.favorites);
  const recentIds = usePreferences((state) => state.recentTools);

  // Reset list scroll position to the very top whenever the query changes or dialog opens.
  // Also runs on the next animation frame so it wins after cmdk's internal scrollIntoView({ block: 'nearest' }).
  useLayoutEffect(() => {
    if (!open) return undefined;
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
    const frame = requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [query, open]);

  // Global shortcuts: Cmd/Ctrl+K toggles the palette; "/" opens it when not typing.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      } else if (event.key === '/' && !open && !isTypingTarget(event.target)) {
        event.preventDefault();
        onOpenChange(true);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  function handleOpenChange(next: boolean) {
    if (!next) setQuery('');
    onOpenChange(next);
  }

  function goToTool(tool: ToolDefinition) {
    handleOpenChange(false);
    void navigate({ to: '/tools/$slug', params: { slug: tool.slug } });
  }

  const isBrowsing = query.trim().length === 0;
  const favorites = resolveToolIds(favoriteIds);
  const recents = resolveToolIds(recentIds);

  function renderToolItem(tool: ToolDefinition, valuePrefix: string) {
    const Icon = tool.icon;
    return (
      <CommandItem
        key={`${valuePrefix}${tool.id}`}
        value={`${valuePrefix}${tool.id}`}
        keywords={toolKeywords(tool)}
        onSelect={() => goToTool(tool)}
        className="gap-3"
      >
        <Icon aria-hidden />
        <div className="flex min-w-0 flex-col">
          <span className="truncate">{tool.name}</span>
          <span className="truncate text-xs text-muted-foreground">{tool.shortDescription}</span>
        </div>
        <ExecutionModeBadge mode={tool.executionMode} className="ml-auto hidden sm:inline-flex" />
      </CommandItem>
    );
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Search tools"
      description="Search tools by name, description, category, or keyword."
      className="top-[20%] translate-y-0 sm:max-w-xl"
    >
      <CommandInput
        placeholder="Search tools by name, category, or keyword…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList ref={listRef} className="max-h-[min(60vh,420px)]">
        <CommandEmpty>No tools found.</CommandEmpty>

        {isBrowsing && favorites.length > 0 && (
          <CommandGroup heading={<span className="flex items-center gap-1.5"><Star className="size-3" aria-hidden />Favorites</span>}>
            {favorites.map((tool) => renderToolItem(tool, 'favorite:'))}
          </CommandGroup>
        )}
        {isBrowsing && recents.length > 0 && (
          <CommandGroup heading={<span className="flex items-center gap-1.5"><Clock className="size-3" aria-hidden />Recently used</span>}>
            {recents.map((tool) => renderToolItem(tool, 'recent:'))}
          </CommandGroup>
        )}
        {isBrowsing && (favorites.length > 0 || recents.length > 0) && <CommandSeparator />}

        {/* Remount groups when switching back from search to browse so cmdk's DOM-sorting appendChild mutations reset cleanly. */}
        <CommandGroup key={isBrowsing ? 'tools-browse' : 'tools-search'} heading="All tools">
          {toolRegistry.map((tool) => renderToolItem(tool, ''))}
        </CommandGroup>

        <CommandSeparator />
        <CommandGroup key={isBrowsing ? 'cats-browse' : 'cats-search'} heading="Categories">
          <CommandItem
            value="nav:dashboard"
            keywords={['dashboard', 'home', 'all tools']}
            onSelect={() => {
              handleOpenChange(false);
              void navigate({ to: '/' });
            }}
          >
            <LayoutGrid aria-hidden />
            Dashboard
          </CommandItem>
          {categoryCounts
            .filter((category) => category.count > 0)
            .map((category) => {
              const Icon = category.icon;
              return (
                <CommandItem
                  key={category.id}
                  value={`category:${category.id}`}
                  keywords={[category.name, category.description, 'category']}
                  onSelect={() => {
                    handleOpenChange(false);
                    void navigate({ to: '/category/$category', params: { category: category.id } });
                  }}
                >
                  <Icon aria-hidden />
                  {category.name}
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {category.count}
                  </span>
                </CommandItem>
              );
            })}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
