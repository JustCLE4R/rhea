import { Link } from '@tanstack/react-router';
import { Badge } from '@/components/ui/badge';
import { ExecutionModeBadge } from '@/components/tool-kit/ExecutionModeBadge';
import { FavoriteButton } from '@/components/tool-kit/FavoriteButton';
import { getCategory } from '@/registry/categories';
import type { ToolDefinition } from '@/registry/types';

export function ToolCard({ tool }: { tool: ToolDefinition }) {
  const Icon = tool.icon;
  const category = getCategory(tool.category);

  return (
    <article className="group relative flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40 hover:border-foreground/20 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex size-9 items-center justify-center rounded-md border bg-background">
          <Icon className="size-4" aria-hidden />
        </div>
        {/* z-10 keeps the star clickable above the card-wide link overlay. */}
        <FavoriteButton
          toolId={tool.id}
          toolName={tool.name}
          className="relative z-10 -mt-1 -mr-1"
        />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="leading-tight font-medium">
          <Link
            to="/tools/$slug"
            params={{ slug: tool.slug }}
            className="outline-none after:absolute after:inset-0 after:rounded-lg"
          >
            {tool.name}
          </Link>
        </h3>
        <p className="line-clamp-2 text-sm text-muted-foreground">{tool.shortDescription}</p>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1.5">
        {category && <Badge variant="secondary">{category.name}</Badge>}
        <ExecutionModeBadge mode={tool.executionMode} />
      </div>
    </article>
  );
}

export function ToolGrid({ tools }: { tools: readonly ToolDefinition[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {tools.map((tool) => (
        <ToolCard key={tool.id} tool={tool} />
      ))}
    </div>
  );
}
