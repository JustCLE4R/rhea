import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Collapsible JSON tree using native <details>; renders text only (no HTML injection). */

const MAX_CHILDREN = 500;

function Leaf({ value }: { value: unknown }) {
  if (value === null) return <span className="text-muted-foreground">null</span>;
  if (typeof value === 'string') return <span className="text-[var(--syntax-string)] break-all">&quot;{value}&quot;</span>;
  if (typeof value === 'number') return <span className="text-[var(--syntax-number)]">{String(value)}</span>;
  if (typeof value === 'boolean') return <span className="text-[var(--syntax-constant)]">{String(value)}</span>;
  return <span>{String(value)}</span>;
}

function Node({ name, value, depth }: { name: string | null; value: unknown; depth: number }) {
  const label = name !== null ? <span className="text-[var(--syntax-property)]">{name}: </span> : null;
  if (value === null || typeof value !== 'object') {
    return (
      <div className="pl-5 font-mono text-xs leading-6">
        {label}
        <Leaf value={value} />
      </div>
    );
  }
  const isArray = Array.isArray(value);
  const entries = isArray ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
  const summary = isArray ? `Array(${entries.length})` : `{${entries.length} ${entries.length === 1 ? 'key' : 'keys'}}`;
  return (
    <details open={depth < 2} className="group font-mono text-xs leading-6">
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
        {label}
        <span className="text-muted-foreground">{summary}</span>
      </summary>
      <div className={cn('ml-1.5 border-l pl-1.5')}>
        {entries.slice(0, MAX_CHILDREN).map(([key, child]) => (
          <Node key={key} name={isArray ? `[${key}]` : key} value={child} depth={depth + 1} />
        ))}
        {entries.length > MAX_CHILDREN && <div className="pl-5 text-muted-foreground">… {entries.length - MAX_CHILDREN} more</div>}
      </div>
    </details>
  );
}

export function JsonTree({ value }: { value: unknown }) {
  return (
    <section className="max-h-[32rem] overflow-auto rounded-md border bg-card p-2" aria-label="JSON body tree">
      <Node name={null} value={value} depth={0} />
    </section>
  );
}
