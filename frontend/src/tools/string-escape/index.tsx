import { ArrowLeftRight, FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_STRING_ESCAPE_OPTIONS,
  SAMPLE_STRINGS,
  convertStringEscape,
  type EscapeDirection,
  type EscapeFormat,
  type JsQuoteStyle,
} from './logic';
import { toolMeta } from './meta';

const FORMAT_OPTIONS: readonly { value: EscapeFormat; label: string }[] = [
  { value: 'json', label: 'JSON string' },
  { value: 'javascript', label: 'JavaScript literal' },
  { value: 'regex', label: 'Regex pattern' },
  { value: 'sql', label: 'SQL string literal' },
];

const JS_QUOTE_OPTIONS: readonly { value: JsQuoteStyle; label: string }[] = [
  { value: 'single', label: "Single ('…')" },
  { value: 'double', label: 'Double ("…")' },
  { value: 'backtick', label: 'Template (`…`)' },
];

const WRAP_LABELS: Record<EscapeFormat, string> = {
  json: 'Wrap in "…"',
  javascript: 'Wrap in quotes',
  regex: 'Wrap in /…/',
  sql: "Wrap in '…'",
};

export default function StringEscapeTool() {
  const [input, setInput] = useState('');
  const [format, setFormat] = useState<EscapeFormat>(DEFAULT_STRING_ESCAPE_OPTIONS.format);
  const [direction, setDirection] = useState<EscapeDirection>(
    DEFAULT_STRING_ESCAPE_OPTIONS.direction,
  );
  const [wrapInQuotes, setWrapInQuotes] = useState(DEFAULT_STRING_ESCAPE_OPTIONS.wrapInQuotes);
  const [jsQuote, setJsQuote] = useState<JsQuoteStyle>(DEFAULT_STRING_ESCAPE_OPTIONS.jsQuote);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () => convertStringEscape(deferredInput, { format, direction, wrapInQuotes, jsQuote }),
    [deferredInput, format, direction, wrapInQuotes, jsQuote],
  );

  function loadSample() {
    setDirection('escape');
    setInput(SAMPLE_STRINGS[format]);
  }

  function swap() {
    setDirection((prev) => (prev === 'escape' ? 'unescape' : 'escape'));
    if (result.output !== '' && !result.error) {
      setInput(result.output);
    }
  }

  function reset() {
    setInput('');
    setFormat(DEFAULT_STRING_ESCAPE_OPTIONS.format);
    setDirection(DEFAULT_STRING_ESCAPE_OPTIONS.direction);
    setWrapInQuotes(DEFAULT_STRING_ESCAPE_OPTIONS.wrapInQuotes);
    setJsQuote(DEFAULT_STRING_ESCAPE_OPTIONS.jsQuote);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={swap}
            disabled={input === '' && result.output === ''}
          >
            <ArrowLeftRight aria-hidden />
            Swap
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={loadSample}>
            <FileText aria-hidden />
            Load sample
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <Tabs
            value={direction}
            onValueChange={(value) => setDirection(value === 'unescape' ? 'unescape' : 'escape')}
          >
            <TabsList aria-label="Direction">
              <TabsTrigger value="escape">Escape</TabsTrigger>
              <TabsTrigger value="unescape">Unescape</TabsTrigger>
            </TabsList>
          </Tabs>

          <SelectOption
            label="Format"
            value={format}
            options={FORMAT_OPTIONS}
            onValueChange={setFormat}
            triggerClassName="w-44"
          />

          {format === 'javascript' && (
            <SelectOption
              label="Quotes"
              value={jsQuote}
              options={JS_QUOTE_OPTIONS}
              onValueChange={setJsQuote}
              disabled={direction === 'unescape'}
              triggerClassName="w-36"
            />
          )}

          <ToggleOption
            label={WRAP_LABELS[format]}
            checked={wrapInQuotes}
            onCheckedChange={setWrapInQuotes}
            disabled={direction === 'unescape'}
            hint="Only applies when escaping; unescaping strips surrounding delimiters automatically"
          />
        </OptionsBar>

        <SplitPane>
          <CodeTextarea
            label={direction === 'escape' ? 'Raw string' : 'Escaped string'}
            value={input}
            onChange={setInput}
            placeholder={
              direction === 'escape'
                ? 'Paste raw text to escape…'
                : 'Paste escaped literal to unescape…'
            }
            error={result.error}
            minHeightClassName="min-h-[20rem] lg:min-h-[28rem]"
          />
          <CodeTextarea
            label={direction === 'escape' ? 'Escaped output' : 'Unescaped output'}
            value={result.output}
            placeholder="Result appears here"
            downloadFileName={direction === 'escape' ? 'escaped.txt' : 'unescaped.txt'}
            minHeightClassName="min-h-[20rem] lg:min-h-[28rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
