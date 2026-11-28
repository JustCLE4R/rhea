import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { usePreferences } from '@/store/preferences';
import { Brand } from './Brand';
import { SidebarNav } from './SidebarNav';

/** Desktop sidebar (md and up). Collapses to an icon rail; state persists in preferences. */
export function Sidebar() {
  const collapsed = usePreferences((state) => state.sidebarCollapsed);

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-svh shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex',
        collapsed ? 'w-14' : 'w-60',
      )}
      aria-label="Sidebar"
    >
      <div className={cn('flex h-14 shrink-0 items-center', collapsed ? 'justify-center' : 'px-4')}>
        <Brand collapsed={collapsed} />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <SidebarNav collapsed={collapsed} />
      </ScrollArea>
    </aside>
  );
}
