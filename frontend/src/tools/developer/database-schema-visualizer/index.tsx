import { Download, Loader2, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type * as Dagre from '@dagrejs/dagre';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { downloadText } from '@/lib/download';
import { cn } from '@/lib/utils';
import { type LayoutDirection, layoutSchema } from './layout';
import { buildSvg, edgePath, NODE, parseSchema, SAMPLE_DDL, SAMPLE_PRISMA, type SchemaFormat, type SchemaLayout } from './logic';
import { toolMeta } from './meta';

type DagreModule = typeof Dagre;
let dagrePromise: Promise<DagreModule> | null = null;
/** dagre (~30 KB gzip) is loaded only once a schema needs laying out. */
function loadDagre(): Promise<DagreModule> {
  dagrePromise ??= import('@dagrejs/dagre');
  return dagrePromise;
}

const FORMAT_OPTIONS: readonly { value: SchemaFormat | 'auto'; label: string }[] = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'sql', label: 'SQL DDL' },
  { value: 'prisma', label: 'Prisma schema' },
];
const DIRECTION_OPTIONS: readonly { value: LayoutDirection; label: string }[] = [
  { value: 'LR', label: 'Left → right' },
  { value: 'TB', label: 'Top → bottom' },
];

interface View {
  x: number;
  y: number;
  k: number;
}

export default function DatabaseSchemaVisualizerTool() {
  const [input, setInput] = useState('');
  const [format, setFormat] = useState<SchemaFormat | 'auto'>('auto');
  const [direction, setDirection] = useState<LayoutDirection>('LR');
  const deferred = useDeferredValue(input);
  const parsed = useMemo(() => parseSchema(deferred, format), [deferred, format]);
  const { model } = parsed;
  const [laidOut, setLaidOut] = useState<{ model: typeof model; direction: LayoutDirection; layout: SchemaLayout } | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [hovered, setHovered] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ startX: number; startY: number; view: View } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (model.tables.length === 0) return undefined;
    let cancelled = false;
    void loadDagre().then((dagre) => {
      if (!cancelled) setLaidOut({ model, direction, layout: layoutSchema(dagre, model, direction) });
    });
    return () => {
      cancelled = true;
    };
  }, [model, direction]);

  const layout = laidOut && laidOut.model === model && laidOut.direction === direction ? laidOut.layout : null;
  const svgText = useMemo(() => (layout ? buildSvg(model, layout) : ''), [layout, model]);

  const fit = useCallback(() => {
    const svg = svgRef.current;
    if (!svg || !layout) return;
    const { width, height } = svg.getBoundingClientRect();
    const k = Math.min(1.5, Math.max(0.1, Math.min((width - 40) / Math.max(layout.width, 1), (height - 40) / Math.max(layout.height, 1))));
    setView({ k, x: (width - layout.width * k) / 2, y: (height - layout.height * k) / 2 });
  }, [layout]);

  // Ctrl/⌘ + wheel zooms around the pointer (needs a non-passive listener to stop page zoom/scroll).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      setView((v) => {
        const k = Math.min(3, Math.max(0.1, v.k * (event.deltaY < 0 ? 1.1 : 1 / 1.1)));
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [layout]);

  const zoom = (factor: number) => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    const cx = (rect?.width ?? 0) / 2;
    const cy = (rect?.height ?? 0) / 2;
    setView((v) => {
      const k = Math.min(3, Math.max(0.1, v.k * factor));
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, view };
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start) return;
    setView({ ...start.view, x: start.view.x + event.clientX - start.startX, y: start.view.y + event.clientY - start.startY });
  };
  const onPointerUp = () => {
    drag.current = null;
    setDragging(false);
  };

  const related = useMemo(() => {
    if (!hovered) return null;
    const names = new Set([hovered]);
    const edges = new Set<string>();
    for (const relation of model.relations) {
      if (relation.from === hovered || relation.to === hovered) {
        names.add(relation.from);
        names.add(relation.to);
        edges.add(relation.id);
      }
    }
    return { names, edges };
  }, [hovered, model.relations]);

  const reset = () => {
    setInput('');
    setFormat('auto');
    setDirection('LR');
    setView({ x: 0, y: 0, k: 1 });
  };

  const editorLanguage = parsed.format === 'prisma' ? 'prisma' : 'sql';
  const hasTables = model.tables.length > 0;

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <>
          <Button variant="outline" size="sm" onClick={() => setInput(SAMPLE_DDL)}>
            SQL sample
          </Button>
          <Button variant="outline" size="sm" onClick={() => setInput(SAMPLE_PRISMA)}>
            Prisma sample
          </Button>
        </>
      }
    >
      <OptionsBar>
        <SelectOption label="Input" value={format} options={FORMAT_OPTIONS} onValueChange={setFormat} triggerClassName="w-40" />
        <SelectOption label="Layout" value={direction} options={DIRECTION_OPTIONS} onValueChange={setDirection} triggerClassName="w-40" />
      </OptionsBar>

      <CodeEditor
        label={`Schema (${parsed.format === 'prisma' ? 'Prisma' : 'SQL DDL'})`}
        language={editorLanguage}
        value={input}
        onChange={setInput}
        placeholder={'CREATE TABLE users (id SERIAL PRIMARY KEY);\nCREATE TABLE posts (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id));\n\n…or paste a Prisma schema.'}
        error={parsed.errors[0] ?? null}
        minHeight="10rem"
        maxHeight="20rem"
      />

      <section aria-label="Entity relationship diagram" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground" role="status">
            {hasTables ? `${model.tables.length} tables · ${model.relations.length} relations${model.enums.length ? ` · ${model.enums.length} enums` : ''}` : 'Paste a schema to draw the diagram.'}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="icon" className="size-8" onClick={() => zoom(1 / 1.2)} disabled={!layout} aria-label="Zoom out" title="Zoom out">
              <ZoomOut aria-hidden />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" onClick={() => zoom(1.2)} disabled={!layout} aria-label="Zoom in" title="Zoom in">
              <ZoomIn aria-hidden />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" onClick={fit} disabled={!layout} aria-label="Fit to view" title="Fit to view">
              <Maximize2 aria-hidden />
            </Button>
            <CopyButton value={svgText} label="Copy SVG" successMessage="SVG copied" />
            <Button variant="outline" size="sm" disabled={!svgText} onClick={() => downloadText(svgText, 'schema.svg', 'image/svg+xml')}>
              <Download aria-hidden />
              Download SVG
            </Button>
          </div>
        </div>

        <div className="relative h-[32rem] overflow-hidden rounded-lg border bg-[radial-gradient(circle,var(--border)_1px,transparent_1px)] [background-size:16px_16px]">
          {hasTables && !layout && (
            <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Laying out the diagram…
            </p>
          )}
          <svg
            ref={svgRef}
            className={cn('size-full touch-none select-none', dragging ? 'cursor-grabbing' : 'cursor-grab')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            aria-hidden
          >
            <defs>
              <marker id="erd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" className="fill-muted-foreground" />
              </marker>
            </defs>
            {layout && (
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {layout.edges.map((edge) => (
                  <path
                    key={edge.id}
                    d={edgePath(edge.points)}
                    fill="none"
                    markerEnd="url(#erd-arrow)"
                    className={cn('stroke-muted-foreground transition-opacity', related && !related.edges.has(edge.id) && 'opacity-15', related?.edges.has(edge.id) && 'stroke-primary')}
                    strokeWidth={related?.edges.has(edge.id) ? 2.5 : 1.5}
                  />
                ))}
                {layout.nodes.map((node) => {
                  const table = model.tables.find((t) => t.name === node.name);
                  if (!table) return null;
                  const dimmed = related && !related.names.has(node.name);
                  return (
                    <g
                      key={node.name}
                      transform={`translate(${node.x} ${node.y})`}
                      className={cn('transition-opacity', dimmed && 'opacity-25')}
                      onPointerEnter={() => setHovered(node.name)}
                      onPointerLeave={() => setHovered(null)}
                    >
                      <rect width={node.width} height={node.height} rx={8} className="fill-card stroke-border" />
                      <rect width={node.width} height={NODE.headerHeight} rx={8} className="fill-primary" />
                      <rect y={NODE.headerHeight - 8} width={node.width} height={8} className="fill-primary" />
                      <text x={NODE.paddingX} y={21} className="fill-primary-foreground font-mono text-xs font-semibold">
                        {table.name}
                      </text>
                      {table.columns.map((column, i) => {
                        const y = NODE.headerHeight + 16 + i * NODE.rowHeight;
                        return (
                          <g key={column.name}>
                            <text x={NODE.paddingX} y={y} className={cn('font-mono text-xs', column.primaryKey ? 'fill-warning' : column.foreignKey ? 'fill-primary' : 'fill-foreground')}>
                              {column.primaryKey ? 'PK ' : column.foreignKey ? 'FK ' : ''}
                              {column.name}
                            </text>
                            <text x={node.width - NODE.paddingX} y={y} textAnchor="end" className="fill-muted-foreground font-mono text-xs">
                              {column.type}
                              {column.nullable ? '' : ' !'}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </g>
            )}
          </svg>
        </div>
        <p className="text-xs text-muted-foreground">Drag to pan · Ctrl/⌘ + scroll to zoom · hover a table to highlight its relations · &quot;!&quot; = NOT NULL.</p>

        {hasTables && (
          <details className="rounded-md border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Text summary of tables and relations</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {model.tables.map((table) => (
                <li key={table.name}>
                  <span className="font-mono font-medium">{table.name}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    — {table.columns.map((c) => `${c.name}${c.primaryKey ? ' (PK)' : ''}${c.foreignKey ? ' (FK)' : ''}`).join(', ')}
                  </span>
                </li>
              ))}
            </ul>
            {model.relations.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {model.relations.map((r) => (
                  <li key={r.id} className="font-mono text-xs">
                    {r.from}({r.fromColumns.join(', ')}) → {r.to}({r.toColumns.join(', ')}) · {r.kind}
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}
      </section>
    </ToolPageShell>
  );
}
