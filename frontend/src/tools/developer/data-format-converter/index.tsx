import { ArrowLeftRight, FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import {
  DEFAULT_CONVERT_OPTIONS,
  FORMAT_LABELS,
  SAMPLES,
  convertData,
  formatParseError,
  type DataFormat,
  type IndentSize,
} from './logic';
import { toolMeta } from './meta';

const FORMAT_OPTIONS = (Object.keys(FORMAT_LABELS) as DataFormat[]).map((value) => ({
  value,
  label: FORMAT_LABELS[value],
}));

const INDENT_OPTIONS = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
] as const;

const EXTENSIONS: Record<DataFormat, { ext: string; mime: string }> = {
  json: { ext: 'json', mime: 'application/json' },
  yaml: { ext: 'yaml', mime: 'application/yaml' },
  toml: { ext: 'toml', mime: 'application/toml' },
  csv: { ext: 'csv', mime: 'text/csv' },
};

export default function DataFormatConverterTool() {
  const [input, setInput] = useState('');
  const [from, setFrom] = useState<DataFormat>('json');
  const [to, setTo] = useState<DataFormat>('yaml');
  const [indent, setIndent] = useState<IndentSize>(DEFAULT_CONVERT_OPTIONS.indent);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () => convertData(deferredInput, from, to, { indent }),
    [deferredInput, from, to, indent],
  );

  function swap() {
    if (result.error === null && result.output) setInput(result.output);
    setFrom(to);
    setTo(from);
  }

  function reset() {
    setInput('');
    setFrom('json');
    setTo('yaml');
    setIndent(DEFAULT_CONVERT_OPTIONS.indent);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLES[from])}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption label="From" value={from} options={FORMAT_OPTIONS} onValueChange={setFrom} triggerClassName="w-28" />
          <Button type="button" variant="ghost" size="icon-sm" onClick={swap} aria-label="Swap formats" title="Swap formats">
            <ArrowLeftRight aria-hidden />
          </Button>
          <SelectOption label="To" value={to} options={FORMAT_OPTIONS} onValueChange={setTo} triggerClassName="w-28" />
          <SelectOption
            label="Indent"
            value={String(indent) as '2' | '4'}
            options={INDENT_OPTIONS}
            onValueChange={(value) => setIndent(value === '4' ? 4 : 2)}
            disabled={to === 'csv' || to === 'toml'}
            triggerClassName="w-28"
          />
        </OptionsBar>
        <SplitPane>
          <CodeEditor
            label={`Input (${FORMAT_LABELS[from]})`}
            language={from}
            value={input}
            onChange={setInput}
            placeholder={`Paste ${FORMAT_LABELS[from]} here…`}
            error={result.error ? formatParseError(result.error, from) : null}
            errorLine={result.error?.line}
            minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
          />
          <CodeEditor
            label={`Output (${FORMAT_LABELS[to]})`}
            language={to}
            value={result.output}
            readOnly
            placeholder={`${FORMAT_LABELS[to]} appears here`}
            downloadFileName={`data.${EXTENSIONS[to].ext}`}
            downloadMimeType={EXTENSIONS[to].mime}
            minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
