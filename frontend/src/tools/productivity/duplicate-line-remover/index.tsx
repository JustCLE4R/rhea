import { FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import {
  DEFAULT_DEDUPE_OPTIONS,
  SAMPLE_LINES,
  deduplicateLines,
  type DedupeOptions,
  type KeepOrderMode,
} from './logic';
import { toolMeta } from './meta';

const KEEP_OPTIONS: readonly { value: KeepOrderMode; label: string }[] = [
  { value: 'first', label: 'Keep first occurrence' },
  { value: 'last', label: 'Keep last occurrence' },
];

export default function DuplicateLineRemoverTool() {
  const [input, setInput] = useState('');
  const [opts, setOpts] = useState<DedupeOptions>(DEFAULT_DEDUPE_OPTIONS);

  const deferred = useDeferredValue(input);
  const result = useMemo(() => deduplicateLines(deferred, opts), [deferred, opts]);

  function handleReset() {
    setInput('');
    setOpts(DEFAULT_DEDUPE_OPTIONS);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLE_LINES)}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <ToggleOption
            label="Case-sensitive"
            checked={opts.caseSensitive}
            onCheckedChange={(caseSensitive) => setOpts((p) => ({ ...p, caseSensitive }))}
          />
          <ToggleOption
            label="Trim lines"
            checked={opts.trimBeforeCompare}
            onCheckedChange={(trimBeforeCompare) => setOpts((p) => ({ ...p, trimBeforeCompare }))}
          />
          <ToggleOption
            label="Ignore blank lines"
            checked={opts.ignoreBlankLines}
            onCheckedChange={(ignoreBlankLines) => setOpts((p) => ({ ...p, ignoreBlankLines }))}
          />
          <SelectOption
            label="Order"
            value={opts.keepOrder}
            options={KEEP_OPTIONS}
            onValueChange={(keepOrder) => setOpts((p) => ({ ...p, keepOrder }))}
            triggerClassName="w-48"
          />

          {deferred.length > 0 && (
            <Badge variant="secondary" className="sm:ml-auto" role="status">
              {formatNumber(result.uniqueLines)} unique ·{' '}
              {formatNumber(result.duplicatesRemoved)} duplicates removed
            </Badge>
          )}
        </OptionsBar>

        <SplitPane>
          <CodeTextarea
            label="Input lines"
            value={input}
            onChange={setInput}
            placeholder="Paste one item per line…"
            minHeightClassName="min-h-72"
          />
          <CodeTextarea
            label="Deduplicated lines"
            value={result.output}
            placeholder="Unique lines appear here"
            downloadFileName="unique-lines.txt"
            minHeightClassName="min-h-72"
          />
        </SplitPane>

        {result.frequencies.length > 0 && (
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">
              Line Frequency Table ({formatNumber(result.frequencies.length)} distinct)
            </h2>
            <div className="max-h-72 overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 border-b bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Line</th>
                    <th className="px-3 py-2 text-right font-medium">Occurrences</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono text-xs">
                  {result.frequencies.slice(0, 200).map((entry, idx) => (
                    <tr key={`${entry.line}-${idx}`}>
                      <td className="px-3 py-1.5 break-all">
                        {entry.line || <em className="text-muted-foreground">(blank line)</em>}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">
                        {formatNumber(entry.count)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </ToolPageShell>
  );
}
