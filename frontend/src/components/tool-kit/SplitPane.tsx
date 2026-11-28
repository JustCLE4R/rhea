import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SplitPaneProps {
  children: ReactNode;
  className?: string;
}

/** Responsive input/output layout: two columns on large screens, stacked on mobile. */
export function SplitPane({ children, className }: SplitPaneProps) {
  return <div className={cn('grid grid-cols-1 gap-4 lg:grid-cols-2', className)}>{children}</div>;
}
