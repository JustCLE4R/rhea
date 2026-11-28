import { useEffect, type ReactNode } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyTheme, onSystemThemeChange, resolveTheme } from '@/lib/theme';
import { usePreferences } from '@/store/preferences';

/** Keeps the `dark` class on <html> in sync with the stored preference and OS setting. */
function ThemeSync() {
  const theme = usePreferences((state) => state.theme);

  useEffect(() => {
    applyTheme(resolveTheme(theme));
    if (theme !== 'system') return undefined;
    return onSystemThemeChange((prefersDark) => applyTheme(resolveTheme('system', prefersDark)));
  }, [theme]);

  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={300}>
      <ThemeSync />
      {children}
      <Toaster position="bottom-right" closeButton />
    </TooltipProvider>
  );
}
