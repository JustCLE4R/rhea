import { Outlet } from '@tanstack/react-router';
import { useState } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Brand } from './Brand';
import { CommandSearch } from './CommandSearch';
import { Footer } from './Footer';
import { SettingsDialog } from './SettingsDialog';
import { Sidebar } from './Sidebar';
import { SidebarNav } from './SidebarNav';
import { TopBar } from './TopBar';

export function AppShell() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="flex min-h-svh">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>

      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onOpenSearch={() => setSearchOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />
        <main
          id="main-content"
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6 lg:px-8"
          tabIndex={-1}
        >
          <Outlet />
        </main>
        <Footer onOpenSearch={() => setSearchOpen(true)} />
      </div>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0">
          <SheetHeader className="h-14 justify-center border-b border-sidebar-border px-4">
            <SheetTitle asChild>
              <div>
                <Brand onNavigate={() => setMobileNavOpen(false)} />
              </div>
            </SheetTitle>
            <SheetDescription className="sr-only">Site navigation</SheetDescription>
          </SheetHeader>
          <ScrollArea className="min-h-0 flex-1">
            <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}
