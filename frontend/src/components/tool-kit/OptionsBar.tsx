import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface OptionsBarProps {
  children: ReactNode;
  className?: string;
}

/** Standard bordered strip of tool options (toggles, selects, mode tabs). Wraps on small screens. */
export function OptionsBar({ children, className }: OptionsBarProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3',
        className,
      )}
    >
      {children}
    </div>
  );
}
