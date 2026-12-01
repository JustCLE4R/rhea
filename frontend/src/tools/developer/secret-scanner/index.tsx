import { AlertTriangle, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { countBySeverity, formatReport, SAMPLE_TEXT, type ScanResult, type Severity, SEVERITY_ORDER } from './logic';
import { toolMeta } from './meta';
import type { ScanRequest, ScanResponse } from './worker';

const SCAN_TIMEOUT_MS = 4000;
const DEBOUNCE_MS = 250;

const SEVERITY_CLASSES: Record<Severity, string> = {
  critical: 'bg-destructive text-white',
  high: 'bg-warning text-black',
  medium: 'bg-secondary text-secondary-foreground',
  low: 'bg-muted text-muted-foreground',
};

type ScanState = { status: 'idle' } | { status: 'scanning' } | { status: 'done'; result: ScanResult } | { status: 'timeout' };

export default function SecretScannerTool() {
  const [text, setText] = useState('');
  const [state, setState] = useState<ScanState>({ status: 'idle' });
  const [filter, setFilter] = useState<Severity | 'all'>('all');
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const watchdog = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(debounce.current);
      clearTimeout(watchdog.current);
      workerRef.current?.terminate();
    },
    [],
  );

  const getWorker = (): Worker => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<ScanResponse>) => {
      if (event.data.id !== requestId.current) return;
      clearTimeout(watchdog.current);
      setState({ status: 'done', result: event.data.result });
    };
    workerRef.current = worker;
    return worker;
  };

  // Scans run in the change handler (debounced), never as a derived effect.
  const onChange = (value: string) => {
    setText(value);
    clearTimeout(debounce.current);
    clearTimeout(watchdog.current);
    if (value.trim() === '') {
      requestId.current += 1;
      setState({ status: 'idle' });
      return;
    }
    setState({ status: 'scanning' });
    debounce.current = setTimeout(() => {
      const id = ++requestId.current;
      const request: ScanRequest = { id, text: value };
      getWorker().postMessage(request);
      watchdog.current = setTimeout(() => {
        if (requestId.current !== id) return;
        workerRef.current?.terminate();
        workerRef.current = null;
        setState({ status: 'timeout' });
      }, SCAN_TIMEOUT_MS);
    }, DEBOUNCE_MS);
  };

  const result = state.status === 'done' ? state.result : null;
  const counts = useMemo(() => (result ? countBySeverity(result.findings) : null), [result]);
  const visible = useMemo(() => (result ? result.findings.filter((f) => filter === 'all' || f.severity === filter) : []), [result, filter]);

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => {
        onChange('');
        setFilter('all');
      }}
      actions={
        <Button variant="outline" size="sm" onClick={() => onChange(SAMPLE_TEXT)}>
          Load sample
        </Button>
      }
    >
      <CodeTextarea
        label="Text, config or code to scan"
        value={text}
        onChange={onChange}
        placeholder="Paste .env files, config, logs, code or diffs. Nothing leaves your browser."
        minHeightClassName="min-h-56"
      />

      <section aria-label="Scan results" className="flex flex-col gap-3">
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
          {state.status === 'idle' && <span className="text-muted-foreground">Findings appear here as you type.</span>}
          {state.status === 'scanning' && (
            <span className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Scanning…
            </span>
          )}
          {state.status === 'timeout' && (
            <span className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4" aria-hidden />
              The scan took longer than {SCAN_TIMEOUT_MS / 1000}s and was stopped. Try a smaller input.
            </span>
          )}
          {result && result.findings.length === 0 && (
            <span className="flex items-center gap-2 text-success">
              <ShieldCheck className="size-4" aria-hidden />
              <span className="text-foreground">No secrets detected in {result.linesScanned.toLocaleString()} lines.</span>
            </span>
          )}
          {result && result.findings.length > 0 && counts && (
            <>
              <ShieldAlert className="size-4 text-destructive" aria-hidden />
              <span>
                {result.findings.length} possible {result.findings.length === 1 ? 'secret' : 'secrets'}:
              </span>
              {SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => (
                <Badge key={s} className={SEVERITY_CLASSES[s]}>
                  {counts[s]} {s}
                </Badge>
              ))}
              {result.truncated && <span className="text-muted-foreground">(input or results truncated)</span>}
            </>
          )}
        </div>

        {result && result.findings.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Filter by severity" className="flex flex-wrap gap-1">
                {(['all', ...SEVERITY_ORDER] as const).map((s) => (
                  <Button key={s} size="sm" variant={filter === s ? 'secondary' : 'ghost'} aria-pressed={filter === s} onClick={() => setFilter(s)} className="capitalize">
                    {s}
                  </Button>
                ))}
              </div>
              <CopyButton value={formatReport(result)} label="Copy masked report" successMessage="Report copied" />
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Findings</caption>
                <thead className="bg-muted/50 text-xs">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Severity</th>
                    <th scope="col" className="px-3 py-2 font-medium">Type</th>
                    <th scope="col" className="px-3 py-2 font-medium">Location</th>
                    <th scope="col" className="px-3 py-2 font-medium">Value (masked)</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((finding, i) => (
                    <tr key={`${finding.ruleId}-${finding.line}-${finding.column}-${i}`} className="border-t align-top">
                      <td className="px-3 py-2">
                        <Badge className={cn('capitalize', SEVERITY_CLASSES[finding.severity])}>{finding.severity}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-medium">{finding.name}</p>
                        <p className="text-xs text-muted-foreground">{finding.description}</p>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                        L{finding.line}:{finding.column}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs break-all">
                        {finding.preview}
                        <span className="block text-muted-foreground">
                          {finding.length} chars · entropy {finding.entropy}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <div role="note" className="flex gap-3 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          Scanning runs locally in a background worker; your text is never uploaded or stored. Pattern and entropy checks reduce risk but cannot guarantee that
          no secret is missed (custom or unknown formats) or that every finding is real. If a real secret was exposed, <strong>rotate it</strong> — deleting it from a
          file or commit does not revoke it.
        </p>
      </div>
    </ToolPageShell>
  );
}
