import { AlertTriangle, CheckCircle2, FileText, XCircle } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_ENV_OPTIONS,
  SAMPLE_ENV,
  processEnv,
  type DeduplicateStrategy,
  type EnvOutputMode,
  type ExampleValueStyle,
} from './logic';
import { toolMeta } from './meta';

const DEDUP_OPTIONS: readonly { value: DeduplicateStrategy; label: string }[] = [
  { value: 'keep-all', label: 'Keep all' },
  { value: 'keep-last', label: 'Keep last' },
  { value: 'keep-first', label: 'Keep first' },
];

const EXAMPLE_STYLE_OPTIONS: readonly { value: ExampleValueStyle; label: string }[] = [
  { value: 'empty', label: 'Empty (KEY=)' },
  { value: 'placeholder', label: 'Placeholder (<key>)' },
];

export default function EnvFormatterTool() {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<EnvOutputMode>(DEFAULT_ENV_OPTIONS.mode);
  const [sortKeys, setSortKeys] = useState(DEFAULT_ENV_OPTIONS.sortKeys);
  const [deduplicate, setDeduplicate] = useState<DeduplicateStrategy>(DEFAULT_ENV_OPTIONS.deduplicate);
  const [stripComments, setStripComments] = useState(DEFAULT_ENV_OPTIONS.stripComments);
  const [exampleStyle, setExampleStyle] = useState<ExampleValueStyle>(DEFAULT_ENV_OPTIONS.exampleStyle);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () =>
      processEnv(deferredInput, {
        mode,
        sortKeys,
        deduplicate,
        stripComments,
        exampleStyle,
      }),
    [deferredInput, mode, sortKeys, deduplicate, stripComments, exampleStyle],
  );

  const hasInput = deferredInput.trim().length > 0;
  const errorSummary =
    result.errors.length > 0 ? result.errors.map((err) => err.message).join('\n') : null;

  function reset() {
    setInput('');
    setMode(DEFAULT_ENV_OPTIONS.mode);
    setSortKeys(DEFAULT_ENV_OPTIONS.sortKeys);
    setDeduplicate(DEFAULT_ENV_OPTIONS.deduplicate);
    setStripComments(DEFAULT_ENV_OPTIONS.stripComments);
    setExampleStyle(DEFAULT_ENV_OPTIONS.exampleStyle);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLE_ENV)}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <Tabs
            value={mode}
            onValueChange={(value) => setMode(value === 'example' ? 'example' : 'format')}
          >
            <TabsList aria-label="Output mode">
              <TabsTrigger value="format">Format .env</TabsTrigger>
              <TabsTrigger value="example">Generate .env.example</TabsTrigger>
            </TabsList>
          </Tabs>

          <ToggleOption label="Sort keys" checked={sortKeys} onCheckedChange={setSortKeys} />

          <SelectOption
            label="Duplicates"
            value={deduplicate}
            options={DEDUP_OPTIONS}
            onValueChange={setDeduplicate}
            triggerClassName="w-32"
          />

          <ToggleOption
            label="Strip comments"
            checked={stripComments}
            onCheckedChange={setStripComments}
          />

          <SelectOption
            label="Example values"
            value={exampleStyle}
            options={EXAMPLE_STYLE_OPTIONS}
            onValueChange={setExampleStyle}
            disabled={mode !== 'example'}
            triggerClassName="w-44"
          />

          {hasInput && (
            <div
              className="flex items-center gap-2 text-sm sm:ml-auto"
              role="status"
              aria-live="polite"
            >
              {result.errors.length > 0 ? (
                <span className="flex items-center gap-1.5 text-destructive">
                  <XCircle className="size-4" aria-hidden />
                  {result.errors.length} syntax error{result.errors.length === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-success">
                  <CheckCircle2 className="size-4" aria-hidden />
                  Valid ({result.uniqueKeyCount} variable{result.uniqueKeyCount === 1 ? '' : 's'})
                </span>
              )}
              {result.duplicates.length > 0 && (
                <Badge
                  variant="outline"
                  className="border-warning/40 bg-warning/10 font-medium text-warning"
                >
                  {result.duplicates.length} duplicate{result.duplicates.length === 1 ? '' : 's'}
                </Badge>
              )}
            </div>
          )}
        </OptionsBar>

        {result.duplicates.length > 0 && (
          <section
            aria-label="Duplicate keys"
            role="status"
            className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
                Duplicate keys detected ({result.duplicates.length})
              </span>
              {deduplicate === 'keep-all' && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setDeduplicate('keep-last')}
                >
                  Keep last occurrence
                </Button>
              )}
            </div>
            <ul className="flex flex-wrap gap-2">
              {result.duplicates.map((dup) => (
                <li
                  key={`${dup.key}-${dup.line}`}
                  className="rounded border border-warning/30 bg-card px-2.5 py-1 font-mono text-xs"
                >
                  <strong>{dup.key}</strong>{' '}
                  <span className="text-muted-foreground">
                    (line {dup.line}, first on line {dup.firstLine})
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <SplitPane>
          <CodeEditor
            label=".env input"
            language="env"
            value={input}
            onChange={setInput}
            placeholder="Paste your .env contents here, e.g. DATABASE_URL=postgres://…"
            error={errorSummary}
            errorLine={result.errors[0]?.line}
            minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
          />
          <CodeEditor
            label={mode === 'example' ? '.env.example output (values stripped)' : 'Formatted .env'}
            language="env"
            value={result.output}
            readOnly
            placeholder={
              mode === 'example'
                ? 'Sanitized .env.example appears here'
                : 'Formatted .env appears here'
            }
            downloadFileName={mode === 'example' ? '.env.example' : '.env'}
            minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
          />
        </SplitPane>

        <p className="text-xs text-muted-foreground">
          Secrets and environment values are processed locally in your browser and never stored or transmitted.
        </p>
      </div>
    </ToolPageShell>
  );
}
