import { ShieldCheck } from 'lucide-react';
import { isApplePlatform } from '@/lib/platform';
import { SITE_NAME } from '@/lib/site';
import { toolRegistry } from '@/registry';
import { BrandLogo } from './Brand';

export interface FooterProps {
  onOpenSearch?: () => void;
}

const shortcutLabel = isApplePlatform() ? '⌘K' : 'Ctrl K';

export function Footer({ onOpenSearch }: FooterProps) {
  return (
    <footer className="border-t bg-background/60 text-xs text-muted-foreground">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between md:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <BrandLogo className="size-4 rounded-[4px] shadow-none" />
            {SITE_NAME}
          </span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="size-3.5 shrink-0 text-success" aria-hidden />
            Browser tools run 100% locally — your data never leaves your device.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="tabular-nums">
            {toolRegistry.length} {toolRegistry.length === 1 ? 'tool' : 'tools'}
          </span>
          {onOpenSearch && (
            <>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={onOpenSearch}
                className="inline-flex items-center gap-1.5 rounded transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span>Quick jump</span>
                <kbd className="pointer-events-none inline-flex h-4 items-center rounded border bg-muted px-1 font-mono text-[10px] font-medium text-muted-foreground">
                  {shortcutLabel}
                </kbd>
              </button>
            </>
          )}
        </div>
      </div>
    </footer>
  );
}
