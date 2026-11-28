import { FileText, Loader2, TimerOff } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  FLAG_LABELS,
  MAX_MATCHES,
  RUN_TIMEOUT_MS,
  SAMPLE,
  SUPPORTED_FLAGS,
  runRegex,
  toSegments,
  type RegexRequest,
  type RegexResult,
} from './logic';
import { toolMeta } from './meta';
import type { WorkerRequest, WorkerResponse } from './worker';

const DEBOUNCE_MS = 120;

interface State {
  pattern: string;
  flags: string;
  text: string;
  replacement: string;
  replaceEnabled: boolean;
}

const INITIAL: State = { pattern: '', flags: 'g', text: '', replacement: '', replaceEnabled: false };

type RunStatus = 'idle' | 'running' | 'timeout';

const MARK_CLASSES = ['bg-warning/30', 'bg-success/25'];

export default function RegexTesterTool() {
  const id = useId();
  const [state, setState] = useState<State>(INITIAL);
  const [result, setResult] = useState<RegexResult | null>(null);
  const [status, setStatus] = useState<RunStatus>('idle');

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const pendingRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Terminate the worker and timers when leaving the tool.
  useEffect(
    () => () => {
      clearTimeout(debounceRef.current);
      clearTimeout(timeoutRef.current);
      workerRef.current?.terminate();
    },
    [],
  );

  function getWorker(): Worker {
    if (!workerRef.current) {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (event.data.id !== requestIdRef.current) return;
        pendingRef.current = false;
        clearTimeout(timeoutRef.current);
        setResult(event.data.result);
        setStatus('idle');
      };
      workerRef.current = worker;
    }
    return workerRef.current;
  }

  function execute(request: RegexRequest) {
    const requestId = ++requestIdRef.current;
    if (typeof Worker === 'undefined') {
      setResult(runRegex(request));
      setStatus('idle');
      return;
    }
    // A still-running request may be stuck in catastrophic backtracking: replace the worker.
    if (pendingRef.current) {
      workerRef.current?.terminate();
      workerRef.current = null;
    }
    pendingRef.current = true;
    setStatus('running');
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      if (requestId !== requestIdRef.current) return;
      workerRef.current?.terminate();
      workerRef.current = null;
      pendingRef.current = false;
      setResult(null);
      setStatus('timeout');
    }, RUN_TIMEOUT_MS);
    const message: WorkerRequest = { id: requestId, request };
    getWorker().postMessage(message);
  }

  function update(patch: Partial<State>) {
    const next = { ...state, ...patch };
    setState(next);
    clearTimeout(debounceRef.current);
    if (next.pattern === '') {
      requestIdRef.current += 1;
      setResult(null);
      setStatus('idle');
      return;
    }
    debounceRef.current = setTimeout(
      () => execute({ pattern: next.pattern, flags: next.flags, text: next.text, replacement: next.replaceEnabled ? next.replacement : null }),
      DEBOUNCE_MS,
    );
  }

  function toggleFlag(flag: string, enabled: boolean) {
    update({ flags: enabled ? `${state.flags}${flag}` : state.flags.replace(flag, '') });
  }

  function reset() {
    clearTimeout(debounceRef.current);
    clearTimeout(timeoutRef.current);
    requestIdRef.current += 1;
    setState(INITIAL);
    setResult(null);
    setStatus('idle');
  }

  const segments = result && !result.error ? toSegments(state.text, result.matches) : [];
  const groupCount = result?.matches[0]?.groups.length ?? 0;
  const namedKeys = result?.matches[0]?.named ? Object.keys(result.matches[0].named) : [];

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => update({ ...SAMPLE, replaceEnabled: true })}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-pattern`}>Pattern</Label>
          <div className="flex items-center rounded-md border bg-transparent font-mono text-sm shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
            <span className="pl-3 text-muted-foreground">/</span>
            <Input
              id={`${id}-pattern`}
              value={state.pattern}
              onChange={(event) => update({ pattern: event.target.value })}
              placeholder="[A-Z]\w+"
              className="border-0 bg-transparent font-mono shadow-none focus-visible:ring-0 dark:bg-transparent"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={result?.error ? true : undefined}
            />
            <span className="pr-3 text-muted-foreground">/{state.flags}</span>
          </div>
          {result?.error && (
            <p role="alert" className="text-sm text-destructive">
              {result.error}
            </p>
          )}
        </div>

        <OptionsBar>
          {SUPPORTED_FLAGS.map((flag) => (
            <ToggleOption
              key={flag}
              label={`${flag} (${FLAG_LABELS[flag]})`}
              checked={state.flags.includes(flag)}
              onCheckedChange={(enabled) => toggleFlag(flag, enabled)}
            />
          ))}
          <ToggleOption label="Replace" checked={state.replaceEnabled} onCheckedChange={(replaceEnabled) => update({ replaceEnabled })} />
        </OptionsBar>

        {state.replaceEnabled && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-replacement`}>Replacement</Label>
            <Input
              id={`${id}-replacement`}
              value={state.replacement}
              onChange={(event) => update({ replacement: event.target.value })}
              placeholder="$1, $<name>, $& …"
              className="font-mono text-sm"
              spellCheck={false}
            />
          </div>
        )}

        <CodeTextarea
          label="Test string"
          value={state.text}
          onChange={(text) => update({ text })}
          placeholder="Text to run the pattern against…"
          minHeightClassName="min-h-40"
        />

        <section aria-label="Matches" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
            {status === 'running' && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
            {status === 'timeout' ? (
              <span className="flex items-center gap-1.5 text-destructive">
                <TimerOff className="size-4" aria-hidden />
                Stopped after {RUN_TIMEOUT_MS / 1000}s: the pattern is likely catastrophically backtracking.
              </span>
            ) : result && !result.error ? (
              <span className="text-muted-foreground">
                {result.matches.length} match{result.matches.length === 1 ? '' : 'es'}
                {result.truncated && ` (stopped at ${MAX_MATCHES})`}
              </span>
            ) : null}
          </div>
          {segments.length > 0 && (
            <pre className="max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words">
              {segments.map((segment, index) =>
                segment.match === null ? (
                  <span key={index}>{segment.text}</span>
                ) : (
                  <mark
                    key={index}
                    className={cn('rounded-sm text-foreground', MARK_CLASSES[segment.match % MARK_CLASSES.length])}
                    title={`Match ${segment.match + 1}`}
                  >
                    {segment.text}
                  </mark>
                ),
              )}
            </pre>
          )}
        </section>

        {result && result.matches.length > 0 && (groupCount > 0 || result.matches.length > 0) && (
          <section aria-label="Capture groups" className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Match</th>
                  <th className="px-3 py-2 font-medium">Index</th>
                  {Array.from({ length: groupCount }, (_, i) => (
                    <th key={i} className="px-3 py-2 font-medium">
                      {namedKeys[i] ? `$<${namedKeys[i]}>` : `$${i + 1}`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {result.matches.slice(0, 200).map((match, index) => (
                  <tr key={`${match.index}-${index}`} className="border-b last:border-0">
                    <td className="px-3 py-1.5 text-muted-foreground">{index + 1}</td>
                    <td className="px-3 py-1.5 break-all">{match.text === '' ? <em className="text-muted-foreground">empty</em> : match.text}</td>
                    <td className="px-3 py-1.5 tabular-nums">{match.index}</td>
                    {match.groups.map((group, groupIndex) => (
                      <td key={groupIndex} className="px-3 py-1.5 break-all">
                        {group ?? <span className="text-muted-foreground">undefined</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {result.matches.length > 200 && (
              <p className="px-3 py-2 text-xs text-muted-foreground">Showing the first 200 matches.</p>
            )}
          </section>
        )}

        {state.replaceEnabled && result?.replaced !== null && result?.replaced !== undefined && (
          <CodeTextarea label="Replace preview" value={result.replaced} minHeightClassName="min-h-32" />
        )}
      </div>
    </ToolPageShell>
  );
}
