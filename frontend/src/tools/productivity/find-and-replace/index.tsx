import { FileText, Loader2, TimerOff } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatNumber } from '@/lib/format';
import {
  DEFAULT_FIND_REPLACE_OPTIONS,
  RUN_TIMEOUT_MS,
  SAMPLE_FIND_REPLACE,
  runFindAndReplace,
  type FindReplaceOptions,
  type FindReplaceRequest,
  type FindReplaceResult,
} from './logic';
import { toolMeta } from './meta';
import type { FindReplaceWorkerRequest, FindReplaceWorkerResponse } from './worker';

const DEBOUNCE_MS = 100;

type WorkerState = 'idle' | 'running' | 'timeout';

export default function FindAndReplaceTool() {
  const findId = useId();
  const replaceId = useId();

  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [opts, setOpts] = useState<FindReplaceOptions>(DEFAULT_FIND_REPLACE_OPTIONS);

  const [workerResult, setWorkerResult] = useState<FindReplaceResult | null>(null);
  const [workerState, setWorkerState] = useState<WorkerState>('idle');

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const pendingRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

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
      worker.onmessage = (event: MessageEvent<FindReplaceWorkerResponse>) => {
        if (event.data.id !== requestIdRef.current) return;
        pendingRef.current = false;
        clearTimeout(timeoutRef.current);
        setWorkerResult(event.data.result);
        setWorkerState('idle');
      };
      workerRef.current = worker;
    }
    return workerRef.current;
  }

  function scheduleRegexWorker(req: FindReplaceRequest) {
    clearTimeout(debounceRef.current);
    if (!req.text || !req.find) {
      requestIdRef.current += 1;
      setWorkerResult({ output: req.text, matchCount: 0, error: null });
      setWorkerState('idle');
      return;
    }

    debounceRef.current = setTimeout(() => {
      const reqId = ++requestIdRef.current;
      if (typeof Worker === 'undefined') {
        setWorkerResult(runFindAndReplace(req));
        setWorkerState('idle');
        return;
      }

      if (pendingRef.current) {
        workerRef.current?.terminate();
        workerRef.current = null;
      }
      pendingRef.current = true;
      setWorkerState('running');
      clearTimeout(timeoutRef.current);

      timeoutRef.current = setTimeout(() => {
        if (reqId !== requestIdRef.current) return;
        workerRef.current?.terminate();
        workerRef.current = null;
        pendingRef.current = false;
        setWorkerResult(null);
        setWorkerState('timeout');
      }, RUN_TIMEOUT_MS);

      const message: FindReplaceWorkerRequest = { id: reqId, request: req };
      getWorker().postMessage(message);
    }, DEBOUNCE_MS);
  }

  function updateAll(
    nextText: string,
    nextFind: string,
    nextReplace: string,
    nextOpts: FindReplaceOptions,
  ) {
    setText(nextText);
    setFind(nextFind);
    setReplaceWith(nextReplace);
    setOpts(nextOpts);

    if (nextOpts.useRegex) {
      scheduleRegexWorker({
        text: nextText,
        find: nextFind,
        replaceWith: nextReplace,
        options: nextOpts,
      });
    } else {
      clearTimeout(debounceRef.current);
      clearTimeout(timeoutRef.current);
      requestIdRef.current += 1;
      setWorkerState('idle');
    }
  }

  const deferredText = useDeferredValue(text);
  const plainResult = useMemo(() => {
    if (opts.useRegex) return null;
    return runFindAndReplace({
      text: deferredText,
      find,
      replaceWith,
      options: opts,
    });
  }, [deferredText, find, replaceWith, opts]);

  const activeResult = opts.useRegex ? workerResult : plainResult;

  function handleReset() {
    clearTimeout(debounceRef.current);
    clearTimeout(timeoutRef.current);
    requestIdRef.current += 1;
    setText('');
    setFind('');
    setReplaceWith('');
    setOpts(DEFAULT_FIND_REPLACE_OPTIONS);
    setWorkerResult(null);
    setWorkerState('idle');
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            updateAll(
              SAMPLE_FIND_REPLACE.text,
              SAMPLE_FIND_REPLACE.find,
              SAMPLE_FIND_REPLACE.replaceWith,
              { ...opts, useRegex: true },
            )
          }
        >
          <FileText aria-hidden />
          Load regex sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={findId}>{opts.useRegex ? 'Find regex pattern' : 'Find text'}</Label>
            <Input
              id={findId}
              value={find}
              onChange={(e) => updateAll(text, e.target.value, replaceWith, opts)}
              placeholder={opts.useRegex ? 'e.g. (\\d{4})-(\\d{2})' : 'Text to find…'}
              aria-invalid={Boolean(activeResult?.error)}
              className="font-mono text-sm"
              spellCheck={false}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={replaceId}>
              {opts.useRegex ? 'Replace with ($1, $& supported)' : 'Replace with'}
            </Label>
            <Input
              id={replaceId}
              value={replaceWith}
              onChange={(e) => updateAll(text, find, e.target.value, opts)}
              placeholder={opts.useRegex ? 'e.g. [$1/$2]' : 'Replacement text…'}
              className="font-mono text-sm"
              spellCheck={false}
            />
          </div>
        </div>

        {activeResult?.error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {activeResult.error}
          </div>
        )}

        {workerState === 'timeout' && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            <TimerOff className="size-4 shrink-0" aria-hidden />
            <span>
              Stopped after {RUN_TIMEOUT_MS / 1000}s — the regex pattern appears to be
              catastrophically backtracking.
            </span>
          </div>
        )}

        <OptionsBar>
          <ToggleOption
            label="Regular expression"
            checked={opts.useRegex}
            onCheckedChange={(useRegex) => updateAll(text, find, replaceWith, { ...opts, useRegex })}
          />
          <ToggleOption
            label="Case-sensitive"
            checked={opts.caseSensitive}
            onCheckedChange={(caseSensitive) =>
              updateAll(text, find, replaceWith, { ...opts, caseSensitive })
            }
          />
          <ToggleOption
            label="Multiline (^/$)"
            checked={opts.multiline}
            disabled={!opts.useRegex}
            onCheckedChange={(multiline) =>
              updateAll(text, find, replaceWith, { ...opts, multiline })
            }
            hint="Applies to regex mode only"
          />
          <ToggleOption
            label="Replace all (global)"
            checked={opts.replaceAll}
            onCheckedChange={(replaceAll) =>
              updateAll(text, find, replaceWith, { ...opts, replaceAll })
            }
          />

          <div className="flex items-center gap-2 sm:ml-auto" role="status" aria-live="polite">
            {workerState === 'running' && (
              <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
            )}
            {find.length > 0 && activeResult && !activeResult.error && (
              <Badge variant="secondary">
                {formatNumber(activeResult.matchCount)}{' '}
                {activeResult.matchCount === 1 ? 'match' : 'matches'}
              </Badge>
            )}
          </div>
        </OptionsBar>

        <SplitPane>
          <CodeTextarea
            label="Source text"
            value={text}
            onChange={(next) => updateAll(next, find, replaceWith, opts)}
            placeholder="Paste multi-line text here…"
            minHeightClassName="min-h-72"
          />
          <CodeTextarea
            label="Result"
            value={activeResult?.output ?? ''}
            placeholder="Updated text appears here"
            downloadFileName="replaced.txt"
            minHeightClassName="min-h-72"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
