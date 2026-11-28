import { Download, History, Upload } from 'lucide-react';
import { useRef, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { downloadText } from '@/lib/download';
import { cn } from '@/lib/utils';
import { buildPreferencesExport, parsePreferencesFile, usePreferences } from '@/store/preferences';
import { THEME_OPTIONS } from './ThemeToggle';

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MAX_IMPORT_BYTES = 256 * 1024;

function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const theme = usePreferences((state) => state.theme);
  const setTheme = usePreferences((state) => state.setTheme);
  const favoritesCount = usePreferences((state) => state.favorites.length);
  const recentCount = usePreferences((state) => state.recentTools.length);
  const clearRecentTools = usePreferences((state) => state.clearRecentTools);
  const importPreferences = usePreferences((state) => state.importPreferences);

  function handleExport() {
    const payload = buildPreferencesExport(usePreferences.getState());
    const date = new Date().toISOString().slice(0, 10);
    downloadText(JSON.stringify(payload, null, 2), `tools-preferences-${date}.json`, 'application/json');
    toast.success('Preferences exported');
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast.error('That file is too large to be a preferences export.');
      return;
    }
    const result = parsePreferencesFile(await file.text());
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    importPreferences(result.data);
    toast.success(
      `Imported ${result.data.favorites.length} favorite${result.data.favorites.length === 1 ? '' : 's'}`,
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Preferences are stored only in this browser. Export them to move to another device.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          <SettingsSection title="Appearance" description="Choose a theme or follow your system.">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
              {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                <Button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={theme === value}
                  variant="outline"
                  size="sm"
                  onClick={() => setTheme(value)}
                  className={cn(theme === value && 'border-ring bg-accent ring-1 ring-ring/40')}
                >
                  <Icon aria-hidden />
                  {label}
                </Button>
              ))}
            </div>
          </SettingsSection>

          <Separator />

          <SettingsSection
            title="Backup & transfer"
            description={`${favoritesCount} favorite${favoritesCount === 1 ? '' : 's'}, ${recentCount} recent tool${recentCount === 1 ? '' : 's'}.`}
          >
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleExport}>
                <Download aria-hidden />
                Export JSON
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload aria-hidden />
                Import JSON
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(event) => void handleImport(event)}
              />
            </div>
          </SettingsSection>

          <Separator />

          <SettingsSection title="History" description="Recently used tools shown on the dashboard.">
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={recentCount === 0}
                onClick={() => {
                  clearRecentTools();
                  toast.success('Recently used history cleared');
                }}
              >
                <History aria-hidden />
                Clear recently used
              </Button>
            </div>
          </SettingsSection>
        </div>
      </DialogContent>
    </Dialog>
  );
}
