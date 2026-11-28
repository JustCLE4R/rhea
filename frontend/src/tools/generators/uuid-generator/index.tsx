import { CheckCircle2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_ID_OPTIONS,
  MAX_ID_COUNT,
  MIN_ID_COUNT,
  generateIds,
  inspectIdentifier,
  type IdFormat,
  type IdGeneratorOptions,
} from './logic';
import { toolMeta } from './meta';

const FORMAT_OPTIONS: readonly { value: IdFormat; label: string }[] = [
  { value: 'uuid-v4', label: 'UUID v4 (random)' },
  { value: 'uuid-v7', label: 'UUID v7 (time-ordered)' },
  { value: 'ulid', label: 'ULID (Crockford Base32)' },
  { value: 'nanoid', label: 'NanoID (customizable)' },
];

export default function UuidGeneratorTool() {
  const ids = useId();
  const [tab, setTab] = useState<'generate' | 'inspect'>('generate');
  const [options, setOptions] = useState<IdGeneratorOptions>(DEFAULT_ID_OPTIONS);
  const [result, setResult] = useState(() => generateIds(DEFAULT_ID_OPTIONS));
  const [inspectInput, setInspectInput] = useState('');

  const inspected = useMemo(() => inspectIdentifier(inspectInput), [inspectInput]);

  function update(next: IdGeneratorOptions) {
    setOptions(next);
    setResult(generateIds(next));
  }

  function reset() {
    setTab('generate');
    update(DEFAULT_ID_OPTIONS);
    setInspectInput('');
  }

  const isUuid = options.format === 'uuid-v4' || options.format === 'uuid-v7';

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        tab === 'generate' ? (
          <Button
            type="button"
            size="sm"
            onClick={() => update(options)}
            disabled={result.error !== null}
          >
            <RefreshCw aria-hidden />
            Regenerate
          </Button>
        ) : undefined
      }
    >
      <Tabs
        value={tab}
        onValueChange={(val) => setTab(val === 'inspect' ? 'inspect' : 'generate')}
        className="gap-4"
      >
        <TabsList aria-label="Mode">
          <TabsTrigger value="generate">Generate</TabsTrigger>
          <TabsTrigger value="inspect">Validate &amp; Inspect</TabsTrigger>
        </TabsList>

        <TabsContent value="generate">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
            <section
              aria-label="Generator options"
              className="flex flex-col gap-5 rounded-lg border bg-card p-4"
            >
              <SelectOption
                label="Format"
                value={options.format}
                options={FORMAT_OPTIONS}
                onValueChange={(format) =>
                  update({
                    ...options,
                    format,
                    uppercase: format === 'ulid' ? true : options.uppercase,
                  })
                }
                triggerClassName="w-48"
                className="justify-between"
              />

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${ids}-count`}>Quantity</Label>
                  <span className="font-mono text-sm tabular-nums">{options.count}</span>
                </div>
                <Slider
                  id={`${ids}-count`}
                  min={MIN_ID_COUNT}
                  max={MAX_ID_COUNT}
                  step={1}
                  value={[options.count]}
                  onValueChange={([count]) => count !== undefined && update({ ...options, count })}
                  aria-label="Quantity"
                />
              </div>

              {options.format === 'nanoid' ? (
                <div className="flex flex-col gap-4 border-t pt-4">
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <Label htmlFor={`${ids}-nanolen`}>Length</Label>
                      <span className="font-mono text-sm tabular-nums">{options.nanoidLength}</span>
                    </div>
                    <Slider
                      id={`${ids}-nanolen`}
                      min={4}
                      max={64}
                      step={1}
                      value={[options.nanoidLength]}
                      onValueChange={([nanoidLength]) =>
                        nanoidLength !== undefined && update({ ...options, nanoidLength })
                      }
                      aria-label="NanoID length"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${ids}-alphabet`}>Alphabet</Label>
                    <Input
                      id={`${ids}-alphabet`}
                      value={options.nanoidAlphabet}
                      onChange={(e) => update({ ...options, nanoidAlphabet: e.target.value })}
                      className="font-mono text-xs"
                      spellCheck={false}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3 border-t pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`${ids}-upper`}>Uppercase</Label>
                    <Switch
                      id={`${ids}-upper`}
                      checked={options.uppercase}
                      onCheckedChange={(uppercase) => update({ ...options, uppercase })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`${ids}-hyphens`} className={!isUuid ? 'opacity-50' : undefined}>
                      Include hyphens
                    </Label>
                    <Switch
                      id={`${ids}-hyphens`}
                      checked={options.hyphens}
                      disabled={!isUuid}
                      onCheckedChange={(hyphens) => update({ ...options, hyphens })}
                    />
                  </div>
                </div>
              )}
            </section>

            <section aria-label="Generated identifiers" className="flex min-w-0 flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {result.ids.length} identifier{result.ids.length === 1 ? '' : 's'}
                </span>
                <CopyButton
                  value={result.ids.join('\n')}
                  label={result.ids.length > 1 ? 'Copy all' : 'Copy'}
                />
              </div>

              {result.error ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  <ShieldAlert className="size-4 shrink-0" aria-hidden />
                  {result.error}
                </div>
              ) : (
                <ol className="max-h-[32rem] flex flex-col divide-y overflow-auto rounded-lg border bg-card">
                  {result.ids.map((idValue, index) => (
                    <li key={`${index}-${idValue}`} className="flex items-center gap-3 px-3 py-1.5">
                      <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </span>
                      <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">
                        {idValue}
                      </code>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setInspectInput(idValue);
                          setTab('inspect');
                        }}
                      >
                        Inspect
                      </Button>
                      <CopyButton value={idValue} variant="ghost" />
                    </li>
                  ))}
                </ol>
              )}
              <p className="text-xs text-muted-foreground">
                Generated locally via Web Crypto. UUID v7 and ULID batches are monotonic within the
                same millisecond.
              </p>
            </section>
          </div>
        </TabsContent>

        <TabsContent value="inspect" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-inspect`}>UUID or ULID to inspect</Label>
            <Input
              id={`${ids}-inspect`}
              value={inspectInput}
              onChange={(e) => setInspectInput(e.target.value)}
              placeholder="Paste a UUID (e.g. 019412a8-…) or 26-character ULID…"
              className="font-mono text-sm"
              spellCheck={false}
              aria-invalid={inspected.error ? true : undefined}
            />
            {inspected.error && (
              <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                <XCircle className="size-4 shrink-0" aria-hidden />
                {inspected.error}
              </p>
            )}
          </div>

          {inspected.valid && (
            <section
              aria-label="Identifier details"
              className="flex flex-col gap-3 rounded-lg border bg-card p-4"
            >
              <div className="flex flex-wrap items-center gap-2" role="status">
                <Badge
                  variant="outline"
                  className="border-success/30 bg-success/10 font-medium text-success"
                >
                  <CheckCircle2 className="size-3.5" aria-hidden />
                  Valid {inspected.kind?.toUpperCase()}
                </Badge>
                {inspected.version && <Badge variant="secondary">{inspected.version}</Badge>}
                {inspected.variant && <Badge variant="secondary">{inspected.variant}</Badge>}
              </div>

              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-md border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Canonical form</dt>
                  <dd className="mt-1 font-mono text-xs break-all">{inspected.canonical}</dd>
                </div>
                <div className="rounded-md border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Embedded timestamp</dt>
                  <dd className="mt-1 font-mono text-xs">
                    {inspected.timestampIso ? (
                      <>
                        {inspected.timestampIso}{' '}
                        <span className="text-muted-foreground">({inspected.timestampMs} ms)</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">None (purely random / non-time ID)</span>
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
