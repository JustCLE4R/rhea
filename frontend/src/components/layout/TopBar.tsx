import { Menu, PanelLeft, Search, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isApplePlatform } from '@/lib/platform';
import { usePreferences } from '@/store/preferences';
import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';

export interface TopBarProps {
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenMobileNav: () => void;
}

const shortcutLabel = isApplePlatform() ? '⌘K' : 'Ctrl K';

export function TopBar({ onOpenSearch, onOpenSettings, onOpenMobileNav }: TopBarProps) {
  const toggleSidebar = usePreferences((state) => state.toggleSidebar);
  const collapsed = usePreferences((state) => state.sidebarCollapsed);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 md:px-4">
      <Button
        variant="ghost"
        size="icon-sm"
        className="md:hidden"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
      >
        <Menu aria-hidden />
      </Button>
      <div className="md:hidden">
        <Brand />
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        className="hidden md:inline-flex"
        onClick={toggleSidebar}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-pressed={!collapsed}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <PanelLeft aria-hidden />
      </Button>

      <div className="ml-auto flex items-center gap-1 md:ml-2 md:flex-1">
        <Button
          variant="outline"
          onClick={onOpenSearch}
          className="h-8 justify-start gap-2 px-2.5 text-muted-foreground shadow-none md:w-full md:max-w-sm"
          aria-label="Search tools"
          aria-keyshortcuts={isApplePlatform() ? 'Meta+K' : 'Control+K'}
        >
          <Search aria-hidden />
          <span className="hidden text-sm font-normal sm:inline">Search tools…</span>
          <kbd className="pointer-events-none ml-auto hidden h-5 items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium sm:inline-flex">
            {shortcutLabel}
          </kbd>
        </Button>
        <div className="flex items-center gap-1 md:ml-auto">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
          >
            <Settings aria-hidden />
          </Button>
        </div>
      </div>
    </header>
  );
}
