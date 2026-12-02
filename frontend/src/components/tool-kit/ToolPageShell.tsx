import { Link } from '@tanstack/react-router';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getCategory } from '@/registry/categories';
import type { ToolDefinition } from '@/registry/types';
import { ExecutionModeBadge } from './ExecutionModeBadge';
import { FavoriteButton } from './FavoriteButton';

export interface ToolPageShellProps {
  meta: ToolDefinition;
  children: ReactNode;
  /** Tool-specific header actions, e.g. "Load sample". Rendered before Reset. */
  actions?: ReactNode;
  /** When provided, renders a Reset button in the header. */
  onReset?: () => void;
}

/** Standard frame for every tool: breadcrumb, title, badges, favorite toggle, actions. */
export function ToolPageShell({ meta, children, actions, onReset }: ToolPageShellProps) {
  const category = getCategory(meta.category);
  const Icon = meta.icon;

  useEffect(() => {
    const previous = document.title;
    document.title = `${meta.name} · Tools`;
    return () => {
      document.title = previous;
    };
  }, [meta.name]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <li>
              <Link to="/" className="hover:text-foreground">
                Dashboard
              </Link>
            </li>
            {category && (
              <>
                <ChevronRight className="size-3" aria-hidden />
                <li>
                  <Link
                    to="/category/$category"
                    params={{ category: category.id }}
                    className="hover:text-foreground"
                  >
                    {category.name}
                  </Link>
                </li>
              </>
            )}
            <ChevronRight className="size-3" aria-hidden />
            <li aria-current="page" className="text-foreground">
              {meta.name}
            </li>
          </ol>
        </nav>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-card shadow-xs">
              <Icon className="size-5" aria-hidden />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h1 className="text-xl font-semibold tracking-tight">{meta.name}</h1>
              <p className="max-w-3xl text-sm text-muted-foreground">{meta.description}</p>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {category && <Badge variant="secondary">{category.name}</Badge>}
                <ExecutionModeBadge mode={meta.executionMode} variant="long" />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
            {onReset && (
              <Button type="button" variant="outline" size="sm" onClick={onReset}>
                <RotateCcw aria-hidden />
                Reset
              </Button>
            )}
            <FavoriteButton toolId={meta.id} toolName={meta.name} variant="labeled" />
          </div>
        </div>
      </header>

      {/* Direct children are stacked with a consistent gap, so tools can pass sections as siblings
          without their own wrapper (and never end up glued together). */}
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </div>
  );
}
