import { ShieldCheck } from 'lucide-react';
import { isApplePlatform } from '@/lib/platform';
import { SITE_NAME } from '@/lib/site';
import { toolRegistry } from '@/registry';
import { BrandLogo } from './Brand';

export interface FooterProps {
  onOpenSearch?: () => void;
}

const shortcutLabel = isApplePlatform() ? '⌘K' : 'Ctrl K';

const linkClass =
  'rounded transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

export function Footer({ onOpenSearch }: FooterProps) {
  return (
    <footer className="border-t bg-background/60 text-xs text-muted-foreground">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between md:px-6 lg:px-8">
        {/*
          Hanging-separator trick: the row is pulled left by the separator's width (-ml-5) and
          the wrapper clips it. A separator that starts a wrapped line lands in the clipped
          strip, so it only shows between items on the same line. py-1/-my-1 keeps focus rings
          from being clipped vertically.
        */}
        <div className="-my-1 min-w-0 overflow-hidden">
          <p className="-ml-5 flex flex-wrap items-center gap-y-1 py-1">
            <span className="inline-flex items-center gap-1.5 pl-5">
              <BrandLogo className="size-4 rounded-[4px] shadow-none" />
              <strong className="font-medium text-foreground">{SITE_NAME}</strong>
              <span aria-hidden>·</span>
              <span>
                part of{' '}
                <a
                  href="https://yudistira.dev"
                  target="_blank"
                  rel="noreferrer"
                  className={`underline decoration-border underline-offset-4 ${linkClass}`}
                >
                  yudistira.dev
                </a>
              </span>
            </span>
            {/* No gap after the separator: only its w-5 slot is clipped, so any gap would indent the wrapped line. */}
            <span className="inline-flex min-w-0 items-center">
              <span aria-hidden className="w-5 shrink-0 text-center">
                |
              </span>
              <ShieldCheck className="mr-1.5 size-4 shrink-0 text-success" aria-hidden />
              <span>Browser tools run 100% locally — your data never leaves your device.</span>
            </span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-x-2.5 whitespace-nowrap">
          <span className="tabular-nums">
            {toolRegistry.length} {toolRegistry.length === 1 ? 'tool' : 'tools'}
          </span>
          {onOpenSearch && (
            <>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={onOpenSearch}
                className={`inline-flex items-center gap-1.5 ${linkClass}`}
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
