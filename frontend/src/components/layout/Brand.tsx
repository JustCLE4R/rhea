import { Link } from '@tanstack/react-router';
import { SITE_NAME } from '@/lib/site';
import { cn } from '@/lib/utils';

export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn('size-7 shrink-0 shadow-xs rounded-[6px]', className)}
    >
      <rect width="32" height="32" rx="7" fill="#18181b" />
      <rect
        x="0.75"
        y="0.75"
        width="30.5"
        height="30.5"
        rx="6.25"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.14"
        strokeWidth="1.5"
      />
      <rect x="7.2" y="7.2" width="6.8" height="6.8" rx="1.8" fill="#fafafa" />
      <rect x="18" y="7.2" width="6.8" height="6.8" rx="1.8" fill="#fafafa" />
      <rect x="7.2" y="18" width="6.8" height="6.8" rx="1.8" fill="#fafafa" />
      <rect x="18" y="18" width="6.8" height="6.8" rx="1.8" fill="#fafafa" />
      <rect
        x="12.6"
        y="12.6"
        width="6.8"
        height="6.8"
        rx="1.5"
        transform="rotate(45 16 16)"
        fill="#34d399"
        stroke="#18181b"
        strokeWidth="2.2"
      />
    </svg>
  );
}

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
      <BrandLogo />
      {!collapsed && <span>{SITE_NAME}</span>}
    </Link>
  );
}
