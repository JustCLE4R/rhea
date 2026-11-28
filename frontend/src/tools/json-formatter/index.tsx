import { CheckCircle2, FileJson, XCircle } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  DEFAULT_FORMAT_OPTIONS,
  SAMPLE_JSON,
  formatJson,
  formatJsonError,
  type IndentOption,
} from './logic';
import { toolMeta } from './meta';

const INDENT_OPTIONS: { value: IndentOption; label: string }[] = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
  { value: 'tab', label: 'Tab' },
];

function isIndentOption(value: string): value is IndentOption {
  return INDENT_OPTIONS.some((option) => option.value === value);
}

export default function JsonFormatterTool() {
  const [input, setInput] = useState('');
  const [indent, setIndent] = useState<IndentOption>(DEFAULT_FORMAT_OPTIONS.indent);
  const [minify, setMinify] = useState(DEFAULT_FORMAT_OPTIONS.minify);
  const [sortKeys, setSortKeys] = useState(DEFAULT_FORMAT_OPTIONS.sortKeys);
  const ids = useId();

  // Keep typing responsive on very large documents.
  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () => formatJson(deferredInput, { indent, minify, sortKeys }),
    [deferredInput, indent, minify, sortKeys],
  );
  const hasInput = deferredInput.trim().length > 0;

  function reset() {
    setInput('');
    setIndent(DEFAULT_FORMAT_OPTIONS.indent);
    setMinify(DEFAULT_FORMAT_OPTIONS.minify);
    setSortKeys(DEFAULT_FORMAT_OPTIONS.sortKeys);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLE_JSON)}>
          <FileJson aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3">
          <div className="flex items-center gap-2">
            <Label htmlFor={`${ids}-indent`} className="text-sm text-muted-foreground">
              Indent
            </Label>
            <Select
              value={indent}
              onValueChange={(value) => isIndentOption(value) && setIndent(value)}
              disabled={minify}
            >
              <SelectTrigger id={`${ids}-indent`} size="sm" className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INDENT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={`${ids}-minify`} checked={minify} onCheckedChange={setMinify} />
            <Label htmlFor={`${ids}-minify`}>Minify</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={`${ids}-sort`} checked={sortKeys} onCheckedChange={setSortKeys} />
            <Label htmlFor={`${ids}-sort`}>Sort keys</Label>
          </div>
          {hasInput && (
            <p
              className="ml-auto flex items-center gap-1.5 text-sm"
              role="status"
              aria-live="polite"
            >
              {result.error ? (
                <>
                  <XCircle className="size-4 text-destructive" aria-hidden />
                  <span className="text-destructive">Invalid JSON</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                  <span className="text-success">Valid JSON</span>
                </>
              )}
            </p>
          )}
        </div>

        <SplitPane>
          <CodeEditor
            label="Input"
            language="json"
            value={input}
            onChange={setInput}
            placeholder='Paste JSON here, e.g. {"hello": "world"}'
            error={result.error ? formatJsonError(result.error) : null}
            errorLine={result.error?.line}
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
          <CodeEditor
            label="Output"
            language="json"
            value={result.output}
            readOnly
            placeholder="Formatted JSON appears here"
            downloadFileName={minify ? 'data.min.json' : 'data.json'}
            downloadMimeType="application/json"
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
