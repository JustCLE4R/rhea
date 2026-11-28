import { Link } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ToolDefinition } from '@/registry/types';

export interface ToolChipRowProps {
  title: string;
  icon: LucideIcon;
  tools: readonly ToolDefinition[];
  action?: ReactNode;
}

/** Compact horizontal strip of tool links (Favorites, Recently used). */
export function ToolChipRow({ title, icon: TitleIcon, tools, action }: ToolChipRowProps) {
  if (tools.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <TitleIcon className="size-3.5" aria-hidden />
          {title}
        </h2>
        {action}
      </div>
      <ul className="flex flex-wrap gap-2">
        {tools.map((tool) => {
          const Icon = tool.icon;
          return (
            <li key={tool.id}>
              <Link
                to="/tools/$slug"
                params={{ slug: tool.slug }}
                className="flex h-8 items-center gap-2 rounded-md border bg-card px-3 text-sm shadow-xs transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                {tool.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
