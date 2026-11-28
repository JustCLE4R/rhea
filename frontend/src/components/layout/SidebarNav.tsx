import { Link } from '@tanstack/react-router';
import { LayoutGrid, Star, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { categoryCounts, resolveToolIds } from '@/registry';
import { usePreferences } from '@/store/preferences';

export interface SidebarNavProps {
  /** Icon-only rail mode (desktop collapsed sidebar). */
  collapsed?: boolean;
  /** Called after a link is clicked, e.g. to close the mobile drawer. */
  onNavigate?: () => void;
}

const itemClassName =
  'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm text-sidebar-foreground/80 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-accent-foreground';

function NavTooltip({
  collapsed,
  label,
  children,
}: {
  collapsed: boolean;
  label: string;
  children: ReactNode;
}) {
  if (!collapsed) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function SectionHeading({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  if (collapsed) return <div className="mx-2.5 my-2 border-t border-sidebar-border" />;
  return (
    <h2 className="px-2.5 pt-4 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
      {children}
    </h2>
  );
}

function ItemContent({
  icon: Icon,
  label,
  collapsed,
  trailing,
}: {
  icon: LucideIcon;
  label: string;
  collapsed: boolean;
  trailing?: ReactNode;
}) {
  return (
    <>
      <Icon className="size-4 shrink-0" aria-hidden />
      {collapsed ? (
        <span className="sr-only">{label}</span>
      ) : (
        <>
          <span className="truncate">{label}</span>
          {trailing}
        </>
      )}
    </>
  );
}

export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const favoriteIds = usePreferences((state) => state.favorites);
  const favorites = resolveToolIds(favoriteIds);
  const visibleCategories = categoryCounts.filter((category) => category.count > 0);
  const linkClassName = cn(itemClassName, collapsed && 'justify-center px-0');

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 p-2">
      <NavTooltip collapsed={collapsed} label="Dashboard">
        <Link
          to="/"
          activeOptions={{ exact: true, includeSearch: false }}
          className={linkClassName}
          onClick={onNavigate}
        >
          <ItemContent icon={LayoutGrid} label="Dashboard" collapsed={collapsed} />
        </Link>
      </NavTooltip>

      <SectionHeading collapsed={collapsed}>Favorites</SectionHeading>
      {favorites.length === 0 && !collapsed && (
        <p className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-muted-foreground">
          <Star className="size-3" aria-hidden />
          Star a tool to pin it here
        </p>
      )}
      {favorites.map((tool) => (
        <NavTooltip key={tool.id} collapsed={collapsed} label={tool.name}>
          <Link
            to="/tools/$slug"
            params={{ slug: tool.slug }}
            className={linkClassName}
            onClick={onNavigate}
          >
            <ItemContent icon={tool.icon} label={tool.name} collapsed={collapsed} />
          </Link>
        </NavTooltip>
      ))}

      <SectionHeading collapsed={collapsed}>Categories</SectionHeading>
      {visibleCategories.map((category) => (
        <NavTooltip
          key={category.id}
          collapsed={collapsed}
          label={`${category.name} (${category.count})`}
        >
          <Link
            to="/category/$category"
            params={{ category: category.id }}
            className={linkClassName}
            onClick={onNavigate}
          >
            <ItemContent
              icon={category.icon}
              label={category.name}
              collapsed={collapsed}
              trailing={
                <span className="ml-auto rounded-sm bg-sidebar-accent px-1.5 text-[11px] text-muted-foreground tabular-nums">
                  {category.count}
                </span>
              }
            />
          </Link>
        </NavTooltip>
      ))}
    </nav>
  );
}
