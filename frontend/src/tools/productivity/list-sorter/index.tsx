import { FileText, Shuffle } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DEFAULT_LIST_SORTER_OPTIONS,
  SAMPLE_LIST,
  decorateLines,
  extractPreparedLines,
  processList,
  shuffleArray,
  type ListSortMode,
  type ListSorterOptions,
  type QuoteWrapMode,
} from './logic';
import { toolMeta } from './meta';

const SORT_MODES: readonly { value: ListSortMode; label: string }[] = [
  { value: 'natural-asc', label: 'Natural (1, 2, 10)' },
  { value: 'natural-desc', label: 'Natural Desc (10, 2, 1)' },
  { value: 'az', label: 'Alphabetical (A → Z)' },
  { value: 'za', label: 'Alphabetical (Z → A)' },
  { value: 'length-asc', label: 'Length (Shortest first)' },
  { value: 'length-desc', label: 'Length (Longest first)' },
  { value: 'reverse', label: 'Reverse order' },
  { value: 'shuffle', label: 'Random shuffle' },
];

const QUOTE_OPTIONS: readonly { value: QuoteWrapMode; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'double', label: 'Double ("…")' },
  { value: 'single', label: "Single ('…')" },
];

export default function ListSorterTool() {
  const prefixId = useId();
  const suffixId = useId();

  const [input, setInput] = useState('');
  const [opts, setOpts] = useState<ListSorterOptions>(DEFAULT_LIST_SORTER_OPTIONS);
  // Shuffled lines are computed inside event handlers (never inside useEffect)
  const [shuffledLines, setShuffledLines] = useState<string[]>([]);

  const deferredInput = useDeferredValue(input);

  function recomputeShuffle(nextInput: string, nextOpts: ListSorterOptions) {
    const prepared = extractPreparedLines(nextInput, nextOpts);
    setShuffledLines(shuffleArray(prepared));
  }

  function handleInputChange(next: string) {
    setInput(next);
    if (opts.mode === 'shuffle') {
      recomputeShuffle(next, opts);
    }
  }

  function updateOpts(patch: Partial<ListSorterOptions>) {
    const next = { ...opts, ...patch };
    setOpts(next);
    if (next.mode === 'shuffle') {
      recomputeShuffle(input, next);
    }
  }

  const output = useMemo(() => {
    if (opts.mode === 'shuffle') {
      if (shuffledLines.length === 0) return '';
      return decorateLines(shuffledLines, opts);
    }
    return processList(deferredInput, opts).output;
  }, [deferredInput, opts, shuffledLines]);

  function handleReset() {
    setInput('');
    setOpts(DEFAULT_LIST_SORTER_OPTIONS);
    setShuffledLines([]);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const nextOpts: ListSorterOptions = { ...opts, mode: 'shuffle' };
              setOpts(nextOpts);
              recomputeShuffle(input, nextOpts);
            }}
            disabled={input.trim().length === 0}
          >
            <Shuffle aria-hidden />
            Shuffle
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setInput(SAMPLE_LIST);
              if (opts.mode === 'shuffle') recomputeShuffle(SAMPLE_LIST, opts);
            }}
          >
            <FileText aria-hidden />
            Load sample
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption
            label="Order"
            value={opts.mode}
            options={SORT_MODES}
            onValueChange={(mode) => updateOpts({ mode })}
            triggerClassName="w-52"
          />
          <ToggleOption
            label="Case-sensitive"
            checked={opts.caseSensitive}
            disabled={
              opts.mode === 'reverse' ||
              opts.mode === 'shuffle' ||
              opts.mode === 'length-asc' ||
              opts.mode === 'length-desc'
            }
            onCheckedChange={(caseSensitive) => updateOpts({ caseSensitive })}
          />
          <ToggleOption
            label="Trim lines"
            checked={opts.trimLines}
            onCheckedChange={(trimLines) => updateOpts({ trimLines })}
          />
          <ToggleOption
            label="Remove blank lines"
            checked={opts.removeBlankLines}
            onCheckedChange={(removeBlankLines) => updateOpts({ removeBlankLines })}
          />
        </OptionsBar>

        <OptionsBar>
          <div className="flex items-center gap-2">
            <Label htmlFor={prefixId} className="text-sm text-muted-foreground">
              Prefix
            </Label>
            <Input
              id={prefixId}
              value={opts.prefix}
              onChange={(e) => updateOpts({ prefix: e.target.value })}
              placeholder="e.g. - "
              className="h-8 w-28 font-mono text-xs"
            />
          </div>

          <div className="flex items-center gap-2">
            <Label htmlFor={suffixId} className="text-sm text-muted-foreground">
              Suffix
            </Label>
            <Input
              id={suffixId}
              value={opts.suffix}
              onChange={(e) => updateOpts({ suffix: e.target.value })}
              placeholder="e.g. ,"
              className="h-8 w-28 font-mono text-xs"
            />
          </div>

          <SelectOption
            label="Quotes"
            value={opts.quoteWrap}
            options={QUOTE_OPTIONS}
            onValueChange={(quoteWrap) => updateOpts({ quoteWrap })}
            triggerClassName="w-36"
          />
        </OptionsBar>

        <SplitPane>
          <CodeTextarea
            label="Input list"
            value={input}
            onChange={handleInputChange}
            placeholder="Paste one list item per line…"
            minHeightClassName="min-h-72"
          />
          <CodeTextarea
            label="Formatted output"
            value={output}
            placeholder="Sorted or shuffled list appears here"
            downloadFileName="sorted-list.txt"
            minHeightClassName="min-h-72"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
