import { Cloud, Laptop, Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { ExecutionMode } from '@/registry/types';

const MODE_DETAILS: Record<
  ExecutionMode,
  { short: string; long: string; icon: typeof Laptop; className: string }
> = {
  browser: {
    short: 'Local',
    long: 'Runs locally in your browser',
    icon: Laptop,
    className: 'border-success/30 bg-success/10 text-success',
  },
  'server-sync': {
    short: 'Server',
    long: 'Processed on the server',
    icon: Cloud,
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  'server-async': {
    short: 'Server',
    long: 'Queued background job on the server',
    icon: Timer,
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
};

export interface ExecutionModeBadgeProps {
  mode: ExecutionMode;
  /** `short` = "Local"/"Server" pill for cards; `long` = descriptive badge for tool headers. */
  variant?: 'short' | 'long';
  className?: string;
}

export function ExecutionModeBadge({ mode, variant = 'short', className }: ExecutionModeBadgeProps) {
  const details = MODE_DETAILS[mode];
  const Icon = details.icon;
  return (
    <Badge
      variant="outline"
      className={cn('font-normal', details.className, className)}
      title={details.long}
    >
      <Icon aria-hidden />
      {variant === 'long' ? details.long : details.short}
    </Badge>
  );
}
