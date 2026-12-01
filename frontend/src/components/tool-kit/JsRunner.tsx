import { AlertTriangle, CircleX, Info, Terminal } from 'lucide-react';
import { type ReactElement, useCallback, useEffect, useRef, useState } from 'react';
import { appendConsoleEntry, type ConsoleEntry, formatConsoleArgs, type SerializedValue } from '@/lib/sandbox-console';
import { cn } from '@/lib/utils';
import { CopyButton } from './CopyButton';
import { useSandboxFrame } from './SandboxFrame';

/**
 * Runs JavaScript in the isolated `/sandbox/js-runner.html` frame (opaque origin, its own CSP with no
 * network and no eval; code executes in a Worker so infinite loops can always be killed).
 * Used by the JavaScript Playground; reusable by any future tool that needs to run user code.
 */

type RunnerOut = { type: 'run'; id: number; code: string; timeoutMs: number } | { type: 'stop'; id: number };
type RunnerIn =
  | { type: 'console'; id: number; level: ConsoleEntry['level']; args: SerializedValue[] }
  | { type: 'error'; id: number; message: string; line: number | null; column: number | null }
  | { type: 'done'; id: number; durationMs: number }
  | { type: 'timeout'; id: number }
  | { type: 'stopped'; id: number }
  | { type: 'limit'; id: number }
  | { type: 'clear'; id: number };

export type RunStatus = 'idle' | 'running' | 'finished' | 'timeout' | 'stopped';

export interface JsRunner {
  frame: ReactElement;
  ready: boolean;
  status: RunStatus;
  durationMs: number | null;
  entries: ConsoleEntry[];
  /** Line (1-based, in the code that was run) of the last uncaught error, if known. */
  errorLine: number | null;
  run: (code: string, timeoutMs: number) => void;
  stop: () => void;
  clear: () => void;
}

export function useJsRunner(): JsRunner {
  const sandbox = useSandboxFrame<RunnerOut, RunnerIn>('/sandbox/js-runner.html', 'JavaScript sandbox');
  const [status, setStatus] = useState<RunStatus>('idle');
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [errorLine, setErrorLine] = useState<number | null>(null);
  const currentId = useRef(0);
  const stopTimer = useRef<number | undefined>(undefined);
  const { subscribe, post, reload } = sandbox;

  useEffect(
    () =>
      subscribe((message) => {
        if (message.id !== currentId.current) return;
        const add = (entry: ConsoleEntry) => setEntries((list) => appendConsoleEntry(list, entry));
        switch (message.type) {
          case 'console':
            add({ level: message.level, text: formatConsoleArgs(message.args) });
            break;
          case 'error':
            add({ level: 'error', text: message.line ? `${message.message} (line ${message.line})` : message.message });
            if (message.line) setErrorLine(message.line);
            break;
          case 'done':
            setStatus((s) => (s === 'running' ? 'finished' : s));
            setDurationMs(message.durationMs);
            break;
          case 'timeout':
            setStatus('timeout');
            add({ level: 'system', text: 'Stopped: the time limit was reached (infinite loop or long-running code?).' });
            break;
          case 'stopped':
            window.clearTimeout(stopTimer.current);
            setStatus('stopped');
            add({ level: 'system', text: 'Stopped by you.' });
            break;
          case 'limit':
            add({ level: 'system', text: 'Console output limit reached (1,000 messages); further output is dropped.' });
            break;
          case 'clear':
            setEntries([]);
            break;
        }
      }),
    [subscribe],
  );

  useEffect(() => () => window.clearTimeout(stopTimer.current), []);

  const run = useCallback(
    (code: string, timeoutMs: number) => {
      currentId.current += 1;
      setEntries([]);
      setErrorLine(null);
      setDurationMs(null);
      setStatus('running');
      post({ type: 'run', id: currentId.current, code, timeoutMs });
    },
    [post],
  );

  const stop = useCallback(() => {
    const id = currentId.current;
    post({ type: 'stop', id });
    // If the frame itself is unresponsive, replace it.
    window.clearTimeout(stopTimer.current);
    stopTimer.current = window.setTimeout(() => {
      if (currentId.current === id) {
        reload();
        setStatus('stopped');
      }
    }, 1000);
  }, [post, reload]);

  const clear = useCallback(() => setEntries([]), []);

  return { frame: sandbox.frame, ready: sandbox.ready, status, durationMs, entries, errorLine, run, stop, clear };
}

const LEVEL_STYLES: Record<ConsoleEntry['level'], string> = {
  log: 'text-foreground',
  info: 'text-foreground',
  debug: 'text-muted-foreground',
  warn: 'bg-warning/10 text-foreground',
  error: 'bg-destructive/10 text-destructive',
  system: 'text-muted-foreground italic',
};

function LevelIcon({ level }: { level: ConsoleEntry['level'] }) {
  if (level === 'error') return <CircleX className="mt-0.5 size-3.5 shrink-0" aria-label="Error" />;
  if (level === 'warn') return <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-label="Warning" />;
  if (level === 'info' || level === 'system') return <Info className="mt-0.5 size-3.5 shrink-0" aria-label="Info" />;
  return <span className="w-3.5 shrink-0" aria-hidden />;
}

export function ConsoleOutput({ entries, className }: { entries: readonly ConsoleEntry[]; className?: string }) {
  const text = entries.map((e) => `${e.level === 'log' ? '' : `[${e.level}] `}${e.text}`).join('\n');
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Terminal className="size-4" aria-hidden />
          Console
        </span>
        <CopyButton value={text} label="Copy output" successMessage="Console output copied" />
      </div>
      <div role="log" aria-live="polite" aria-label="Console output" className="max-h-96 min-h-40 overflow-auto rounded-md border bg-card font-mono text-xs">
        {entries.length === 0 ? (
          <p className="p-3 text-muted-foreground">Output from console.log, warnings and errors appears here.</p>
        ) : (
          entries.map((entry, i) => (
            <div key={i} className={cn('flex gap-2 border-b px-3 py-1.5 whitespace-pre-wrap break-words last:border-b-0', LEVEL_STYLES[entry.level])}>
              <LevelIcon level={entry.level} />
              <span className="min-w-0">{entry.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
