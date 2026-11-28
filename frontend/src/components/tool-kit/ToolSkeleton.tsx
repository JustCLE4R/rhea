import { Skeleton } from '@/components/ui/skeleton';

/** Placeholder rendered by <Suspense> while a tool's lazy chunk downloads. */
export function ToolSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading tool">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-48" />
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-lg" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
