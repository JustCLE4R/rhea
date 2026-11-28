import { ArrowLeftRight, Download, FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadText } from '@/lib/download';
import { cn } from '@/lib/utils';
import {
  DEFAULT_DIFF_OPTIONS,
  SAMPLE_MODIFIED,
  SAMPLE_ORIGINAL,
  computeDiff,
  createPatch,
  type LineType,
  type SideCell,
} from './logic';
import { toolMeta } from './meta';

type View = 'split' | 'unified';

const LINE_STYLES: Record<LineType | 'empty', string> = {
  equal: '',
  added: 'bg-success/15',
  removed: 'bg-destructive/15',
  empty: 'bg-muted/50',
};

const MARKERS: Record<LineType, string> = { equal: ' ', added: '+', removed: '-' };

function Cell({ cell }: { cell: SideCell }) {
  return (
    <>
      <td className={cn('w-10 border-r px-2 text-right text-muted-foreground select-none', LINE_STYLES[cell.type])}>
        {cell.number ?? ''}
      </td>
      <td className={cn('px-2 whitespace-pre-wrap break-all', LINE_STYLES[cell.type])}>
        {cell.type === 'removed' ? <span className="sr-only">removed: </span> : null}
        {cell.type === 'added' ? <span className="sr-only">added: </span> : null}
        {cell.text || ' '}
      </td>
    </>
  );
}

export default function TextDiffTool() {
  const [original, setOriginal] = useState('');
  const [modified, setModified] = useState('');
  const [view, setView] = useState<View>('split');
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(DEFAULT_DIFF_OPTIONS.ignoreWhitespace);
  const [ignoreCase, setIgnoreCase] = useState(DEFAULT_DIFF_OPTIONS.ignoreCase);

  const deferredOriginal = useDeferredValue(original);
  const deferredModified = useDeferredValue(modified);
  const result = useMemo(
    () => computeDiff(deferredOriginal, deferredModified, { ignoreWhitespace, ignoreCase }),
    [deferredOriginal, deferredModified, ignoreWhitespace, ignoreCase],
  );
  const patch = useMemo(
    () => (result.identical ? '' : createPatch(deferredOriginal, deferredModified)),
    [result.identical, deferredOriginal, deferredModified],
  );
  const hasInput = deferredOriginal !== '' || deferredModified !== '';

  function reset() {
    setOriginal('');
    setModified('');
    setView('split');
    setIgnoreWhitespace(DEFAULT_DIFF_OPTIONS.ignoreWhitespace);
    setIgnoreCase(DEFAULT_DIFF_OPTIONS.ignoreCase);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setOriginal(SAMPLE_ORIGINAL);
            setModified(SAMPLE_MODIFIED);
          }}
        >
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <SplitPane>
          <CodeTextarea label="Original" value={original} onChange={setOriginal} placeholder="Paste the original text…" minHeightClassName="min-h-56" />
          <CodeTextarea label="Modified" value={modified} onChange={setModified} placeholder="Paste the changed text…" minHeightClassName="min-h-56" />
        </SplitPane>

        <OptionsBar>
          <Tabs value={view} onValueChange={(value) => setView(value === 'unified' ? 'unified' : 'split')}>
            <TabsList aria-label="Diff view">
              <TabsTrigger value="split">Side by side</TabsTrigger>
              <TabsTrigger value="unified">Unified</TabsTrigger>
            </TabsList>
          </Tabs>
          <ToggleOption
            label="Ignore whitespace"
            checked={ignoreWhitespace}
            onCheckedChange={setIgnoreWhitespace}
            hint="Ignores all whitespace differences (like git diff -w)"
          />
          <ToggleOption label="Ignore case" checked={ignoreCase} onCheckedChange={setIgnoreCase} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="sm:ml-auto"
            onClick={() => {
              setOriginal(modified);
              setModified(original);
            }}
          >
            <ArrowLeftRight aria-hidden />
            Swap
          </Button>
        </OptionsBar>

        {hasInput && (
          <section aria-label="Differences" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
              {result.identical ? (
                <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
                  No differences{ignoreWhitespace || ignoreCase ? ' (with current ignore options)' : ''}
                </Badge>
              ) : (
                <>
                  <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
                    +{result.stats.added} added
                  </Badge>
                  <Badge variant="outline" className="border-destructive/30 bg-destructive/10 text-destructive">
                    −{result.stats.removed} removed
                  </Badge>
                  <span className="text-xs text-muted-foreground">{result.stats.unchanged} unchanged</span>
                </>
              )}
              {patch && (
                <div className="ml-auto flex items-center gap-1">
                  <CopyButton value={patch} label="Copy patch" variant="ghost" />
                  <Button type="button" variant="ghost" size="sm" onClick={() => downloadText(patch, 'changes.patch', 'text/x-diff')}>
                    <Download aria-hidden />
                    Download .patch
                  </Button>
                </div>
              )}
            </div>

            <div className="max-h-[36rem] overflow-auto rounded-lg border bg-card">
              <table className="w-full border-collapse font-mono text-[13px] leading-relaxed">
                <tbody>
                  {view === 'split'
                    ? result.rows.map((row, index) => (
                        <tr key={index} className="border-b last:border-0">
                          <Cell cell={row.left} />
                          <Cell cell={row.right} />
                        </tr>
                      ))
                    : result.lines.map((line, index) => (
                        <tr key={index} className={cn('border-b last:border-0', LINE_STYLES[line.type])}>
                          <td className="w-10 px-2 text-right text-muted-foreground select-none">{line.oldNumber ?? ''}</td>
                          <td className="w-10 border-r px-2 text-right text-muted-foreground select-none">{line.newNumber ?? ''}</td>
                          <td className="w-5 px-1 text-center text-muted-foreground select-none" aria-hidden>
                            {MARKERS[line.type]}
                          </td>
                          <td className="px-2 whitespace-pre-wrap break-all">
                            {line.type !== 'equal' && <span className="sr-only">{line.type}: </span>}
                            {line.text || ' '}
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
