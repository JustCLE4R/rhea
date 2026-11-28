import { RefreshCw } from 'lucide-react';
import { useId, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ALL_MOCK_FIELDS,
  DEFAULT_LOREM_OPTIONS,
  DEFAULT_MOCK_RECORDS_OPTIONS,
  generateLoremIpsum,
  generateMockRecords,
  type LoremOptions,
  type LoremUnit,
  type MockExportFormat,
  type MockFieldKey,
  type MockRecordsOptions,
} from './logic';
import { toolMeta } from './meta';

const LOREM_UNIT_OPTIONS: readonly { value: LoremUnit; label: string }[] = [
  { value: 'paragraphs', label: 'Paragraphs' },
  { value: 'sentences', label: 'Sentences' },
  { value: 'words', label: 'Words' },
];

const EXPORT_FORMAT_OPTIONS: readonly { value: MockExportFormat; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'csv', label: 'CSV' },
  { value: 'sql', label: 'SQL INSERT' },
];

const DOWNLOAD_META: Record<MockExportFormat, { name: string; mime: string }> = {
  json: { name: 'mock-data.json', mime: 'application/json' },
  csv: { name: 'mock-data.csv', mime: 'text/csv' },
  sql: { name: 'mock-data.sql', mime: 'application/sql' },
};

export default function MockDataGeneratorTool() {
  const ids = useId();
  const [tab, setTab] = useState<'lorem' | 'records'>('records');

  // Tab 1: Lorem Ipsum
  const [loremOpts, setLoremOpts] = useState<LoremOptions>(DEFAULT_LOREM_OPTIONS);
  const [loremText, setLoremText] = useState(() => generateLoremIpsum(DEFAULT_LOREM_OPTIONS));

  // Tab 2: Structured Records
  const [recOpts, setRecOpts] = useState<MockRecordsOptions>(DEFAULT_MOCK_RECORDS_OPTIONS);
  const [recResult, setRecResult] = useState(() =>
    generateMockRecords(DEFAULT_MOCK_RECORDS_OPTIONS),
  );

  function updateLorem(next: LoremOptions) {
    setLoremOpts(next);
    setLoremText(generateLoremIpsum(next));
  }

  function updateRecords(next: MockRecordsOptions) {
    setRecOpts(next);
    setRecResult(generateMockRecords(next));
  }

  function toggleField(field: MockFieldKey, enabled: boolean) {
    const nextFields = enabled
      ? ALL_MOCK_FIELDS.map((f) => f.key).filter(
          (k) => k === field || recOpts.fields.includes(k),
        )
      : recOpts.fields.filter((k) => k !== field);
    updateRecords({ ...recOpts, fields: nextFields });
  }

  function reset() {
    setTab('records');
    updateLorem(DEFAULT_LOREM_OPTIONS);
    updateRecords(DEFAULT_MOCK_RECORDS_OPTIONS);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button
          type="button"
          size="sm"
          onClick={() => {
            if (tab === 'lorem') updateLorem(loremOpts);
            else updateRecords(recOpts);
          }}
        >
          <RefreshCw aria-hidden />
          Regenerate
        </Button>
      }
    >
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v === 'lorem' ? 'lorem' : 'records')}
        className="gap-4"
      >
        <TabsList aria-label="Mock generator mode">
          <TabsTrigger value="records">Structured Records</TabsTrigger>
          <TabsTrigger value="lorem">Lorem Ipsum</TabsTrigger>
        </TabsList>

        <TabsContent value="records">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
            <section
              aria-label="Dataset options"
              className="flex flex-col gap-4 rounded-lg border bg-card p-4"
            >
              <SelectOption
                label="Format"
                value={recOpts.format}
                options={EXPORT_FORMAT_OPTIONS}
                onValueChange={(format) => updateRecords({ ...recOpts, format })}
                triggerClassName="w-36"
                className="justify-between"
              />

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-sm">
                  <Label htmlFor={`${ids}-rows`}>Rows</Label>
                  <span className="font-mono text-xs tabular-nums">{recOpts.rowCount}</span>
                </div>
                <Slider
                  id={`${ids}-rows`}
                  min={1}
                  max={100}
                  step={1}
                  value={[recOpts.rowCount]}
                  onValueChange={([rowCount]) =>
                    rowCount !== undefined && updateRecords({ ...recOpts, rowCount })
                  }
                  aria-label="Number of rows"
                />
              </div>

              {recOpts.format === 'sql' && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-tbl`}>SQL table name</Label>
                  <Input
                    id={`${ids}-tbl`}
                    value={recOpts.tableName}
                    onChange={(e) => updateRecords({ ...recOpts, tableName: e.target.value })}
                    className="font-mono text-sm"
                    spellCheck={false}
                  />
                </div>
              )}

              <div className="flex flex-col gap-2.5 border-t pt-3">
                <span className="text-xs font-medium text-muted-foreground">Included columns</span>
                {ALL_MOCK_FIELDS.map((field) => {
                  const switchId = `${ids}-col-${field.key}`;
                  return (
                    <div key={field.key} className="flex items-center justify-between gap-2">
                      <Label htmlFor={switchId}>{field.label}</Label>
                      <Switch
                        id={switchId}
                        checked={recOpts.fields.includes(field.key)}
                        onCheckedChange={(checked) => toggleField(field.key, checked)}
                      />
                    </div>
                  );
                })}
              </div>
            </section>

            <CodeEditor
              label={`Mock dataset (${recOpts.format.toUpperCase()})`}
              language={recOpts.format}
              value={recResult.output}
              readOnly
              error={recResult.error}
              downloadFileName={DOWNLOAD_META[recOpts.format].name}
              downloadMimeType={DOWNLOAD_META[recOpts.format].mime}
              minHeightClassName="min-h-[24rem] lg:min-h-[34rem]"
            />
          </div>
        </TabsContent>

        <TabsContent value="lorem" className="flex flex-col gap-4">
          <OptionsBar>
            <SelectOption
              label="Generate"
              value={loremOpts.unit}
              options={LOREM_UNIT_OPTIONS}
              onValueChange={(unit) =>
                updateLorem({
                  ...loremOpts,
                  unit,
                  count: unit === 'words' ? 50 : unit === 'sentences' ? 6 : 3,
                })
              }
              triggerClassName="w-36"
            />
            <div className="flex items-center gap-2">
              <Label htmlFor={`${ids}-lcount`} className="text-sm text-muted-foreground">
                Count
              </Label>
              <Input
                id={`${ids}-lcount`}
                type="number"
                min={1}
                max={loremOpts.unit === 'paragraphs' ? 25 : 200}
                value={loremOpts.count}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isInteger(n) && n >= 1) updateLorem({ ...loremOpts, count: n });
                }}
                className="h-8 w-20 font-mono text-sm"
              />
            </div>
            <ToggleOption
              label="Start with 'Lorem ipsum…'"
              checked={loremOpts.startWithClassic}
              onCheckedChange={(startWithClassic) =>
                updateLorem({ ...loremOpts, startWithClassic })
              }
            />
          </OptionsBar>

          <CodeTextarea
            label="Lorem Ipsum output"
            value={loremText}
            downloadFileName="lorem-ipsum.txt"
            minHeightClassName="min-h-[20rem] lg:min-h-[28rem]"
          />
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
