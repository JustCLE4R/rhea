import { Link } from '@tanstack/react-router';
import { Boxes } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SITE_NAME } from '@/lib/site';

export function Brand({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <Link
      to="/"
      onClick={onNavigate}
      className={cn(
        'flex items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        collapsed && 'justify-center',
      )}
      aria-label={`${SITE_NAME} home`}
    >
      <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Boxes className="size-4" aria-hidden />
      </span>
      {!collapsed && <span>{SITE_NAME}</span>}
    </Link>
  );
}
