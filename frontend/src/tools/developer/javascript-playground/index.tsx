import { Loader2, Play, ShieldCheck, Square } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { ConsoleOutput, useJsRunner } from '@/components/tool-kit/JsRunner';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { DEFAULT_TIMEOUT, parseTimeout, SAMPLE_JS, statusText, TIMEOUT_OPTIONS, validateCode } from './logic';
import { toolMeta } from './meta';

export default function JavascriptPlaygroundTool() {
  const [code, setCode] = useState(SAMPLE_JS);
  const [timeout, setTimeoutValue] = useState<string>(DEFAULT_TIMEOUT);
  const [problem, setProblem] = useState<string | null>(null);
  const runner = useJsRunner();
  const running = runner.status === 'running';

  const run = () => {
    const issue = validateCode(code);
    setProblem(issue);
    if (issue || !runner.ready) return;
    runner.run(code, parseTimeout(timeout));
  };

  // Ctrl/⌘ + Enter runs the code (scoped to the editor area, not a global shortcut).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      run();
    }
  };

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => {
        if (running) runner.stop();
        setCode(SAMPLE_JS);
        setTimeoutValue(DEFAULT_TIMEOUT);
        setProblem(null);
        runner.clear();
      }}
      actions={
        <Button variant="outline" size="sm" onClick={() => setCode('')}>
          Clear code
        </Button>
      }
    >
      {runner.frame}
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <Button variant="outline" onClick={runner.stop}>
            <Square aria-hidden />
            Stop
          </Button>
        ) : (
          <Button onClick={run} disabled={!runner.ready}>
            {runner.ready ? <Play aria-hidden /> : <Loader2 className="animate-spin" aria-hidden />}
            Run
          </Button>
        )}
        <SelectOption label="Time limit" value={timeout} options={TIMEOUT_OPTIONS} onValueChange={setTimeoutValue} triggerClassName="w-24" />
        <span role="status" className="text-sm text-muted-foreground">
          {runner.ready ? statusText(runner.status, runner.durationMs) : 'Starting sandbox…'}
        </span>
      </div>

      <SplitPane className="items-start">
        <div onKeyDown={onKeyDown}>
          <CodeEditor
            label="JavaScript"
            language="javascript"
            value={code}
            onChange={setCode}
            error={problem}
            errorLine={runner.errorLine ?? undefined}
            minHeight="24rem"
            downloadFileName="playground.js"
          />
        </div>
        <ConsoleOutput entries={runner.entries} />
      </SplitPane>

      <p className="flex gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0" aria-hidden />
        Code runs only in your browser, inside a sandboxed frame with its own origin: it cannot read this site&apos;s cookies, storage or page, and network
        requests, <code>eval</code> and imports are blocked. It runs in a worker (no DOM), and is stopped after the time limit.
      </p>
    </ToolPageShell>
  );
}
