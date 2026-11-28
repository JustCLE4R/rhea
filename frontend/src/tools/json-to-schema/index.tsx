import { FileJson } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DEFAULT_SCHEMA_OPTIONS, SAMPLE_JSON, generateSchema, type OutputMode } from './logic';
import { toolMeta } from './meta';

export default function JsonToSchemaTool() {
  const id = useId();
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<OutputMode>(DEFAULT_SCHEMA_OPTIONS.mode);
  const [rootName, setRootName] = useState(DEFAULT_SCHEMA_OPTIONS.rootName);
  const [inferOptional, setInferOptional] = useState(DEFAULT_SCHEMA_OPTIONS.inferOptional);
  const [keepNull, setKeepNull] = useState(DEFAULT_SCHEMA_OPTIONS.keepNull);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () => generateSchema(deferredInput, { mode, rootName, inferOptional, keepNull }),
    [deferredInput, mode, rootName, inferOptional, keepNull],
  );

  function reset() {
    setInput('');
    setMode(DEFAULT_SCHEMA_OPTIONS.mode);
    setRootName(DEFAULT_SCHEMA_OPTIONS.rootName);
    setInferOptional(DEFAULT_SCHEMA_OPTIONS.inferOptional);
    setKeepNull(DEFAULT_SCHEMA_OPTIONS.keepNull);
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
        <OptionsBar>
          <Tabs value={mode} onValueChange={(value) => setMode(value === 'zod' ? 'zod' : 'typescript')}>
            <TabsList aria-label="Output format">
              <TabsTrigger value="typescript">TypeScript</TabsTrigger>
              <TabsTrigger value="zod">Zod</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex items-center gap-2">
            <Label htmlFor={`${id}-root`} className="text-sm text-muted-foreground">
              Root type
            </Label>
            <Input
              id={`${id}-root`}
              value={rootName}
              onChange={(event) => setRootName(event.target.value)}
              className="h-8 w-36 font-mono text-sm"
              placeholder="Root"
              spellCheck={false}
            />
          </div>
          <ToggleOption
            label="Infer optional fields"
            checked={inferOptional}
            onCheckedChange={setInferOptional}
            hint="Keys missing from some objects in an array become optional"
          />
          <ToggleOption
            label="Keep null types"
            checked={keepNull}
            onCheckedChange={setKeepNull}
            hint="Off: null values make the field optional instead of `| null`"
          />
        </OptionsBar>
        <SplitPane>
          <CodeEditor
            label="JSON"
            language="json"
            value={input}
            onChange={setInput}
            placeholder='Paste sample JSON, e.g. {"id": 1, "name": "Ada"}'
            error={result.error}
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
          <CodeEditor
            label={mode === 'zod' ? 'Zod schema' : 'TypeScript'}
            language="typescript"
            value={result.output}
            readOnly
            placeholder="Generated types appear here"
            downloadFileName={mode === 'zod' ? 'schema.ts' : 'types.ts'}
            downloadMimeType="text/typescript"
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
