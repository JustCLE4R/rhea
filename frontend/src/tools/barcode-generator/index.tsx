import JsBarcode from 'jsbarcode';
import { Barcode, Download, ShieldAlert } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob, downloadText } from '@/lib/download';
import {
  BARCODE_FORMAT_HINTS,
  BARCODE_SAMPLES,
  DEFAULT_BARCODE_OPTIONS,
  generateBarcodeSvg,
  type BarcodeFormat,
  type BarcodeOptions,
} from './logic';
import { toolMeta } from './meta';

const FORMAT_OPTIONS: readonly { value: BarcodeFormat; label: string }[] = [
  { value: 'CODE128', label: 'Code 128 (general)' },
  { value: 'EAN13', label: 'EAN-13 (retail)' },
  { value: 'UPC', label: 'UPC-A (North America)' },
  { value: 'CODE39', label: 'Code 39 (logistics)' },
  { value: 'ITF', label: 'ITF (cartons)' },
];

export default function BarcodeGeneratorTool() {
  const ids = useId();
  const [value, setValue] = useState(BARCODE_SAMPLES.CODE128);
  const [options, setOptions] = useState<BarcodeOptions>(DEFAULT_BARCODE_OPTIONS);
  const [view, setView] = useState<'preview' | 'svg'>('preview');

  const result = useMemo(() => generateBarcodeSvg(value, options), [value, options]);
  const svgDataUri = useMemo(
    () => (result.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}` : null),
    [result.svg],
  );

  function handleDownloadPng() {
    if (!result.svg || result.error) return;
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, value.trim(), {
      format: options.format,
      width: options.barWidth,
      height: options.height,
      displayValue: options.displayValue,
      lineColor: options.lineColor,
      background: options.background,
      margin: 12,
    });
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, `barcode-${options.format.toLowerCase()}.png`);
    }, 'image/png');
  }

  function reset() {
    setValue(BARCODE_SAMPLES.CODE128);
    setOptions(DEFAULT_BARCODE_OPTIONS);
    setView('preview');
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
          onClick={() => setValue(BARCODE_SAMPLES[options.format])}
        >
          <Barcode aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section aria-label="Barcode options" className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <SelectOption
            label="Symbology"
            value={options.format}
            options={FORMAT_OPTIONS}
            onValueChange={(format) => {
              setOptions({ ...options, format });
              setValue(BARCODE_SAMPLES[format]);
            }}
            triggerClassName="w-48"
            className="justify-between"
          />

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-val`}>Barcode data</Label>
            <Input
              id={`${ids}-val`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={BARCODE_SAMPLES[options.format]}
              className="font-mono"
              spellCheck={false}
              aria-invalid={result.error ? true : undefined}
              aria-describedby={`${ids}-hint`}
            />
            <p id={`${ids}-hint`} className="text-xs text-muted-foreground">
              {BARCODE_FORMAT_HINTS[options.format]}
            </p>
          </div>

          <div className="flex flex-col gap-3 border-t pt-4">
            <div className="flex items-center justify-between text-sm">
              <Label htmlFor={`${ids}-bw`}>Bar width</Label>
              <span className="font-mono text-xs tabular-nums">{options.barWidth}px</span>
            </div>
            <Slider
              id={`${ids}-bw`}
              min={1}
              max={4}
              step={1}
              value={[options.barWidth]}
              onValueChange={([barWidth]) =>
                barWidth !== undefined && setOptions({ ...options, barWidth })
              }
              aria-label="Bar width"
            />
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-sm">
              <Label htmlFor={`${ids}-bh`}>Bar height</Label>
              <span className="font-mono text-xs tabular-nums">{options.height}px</span>
            </div>
            <Slider
              id={`${ids}-bh`}
              min={40}
              max={160}
              step={5}
              value={[options.height]}
              onValueChange={([height]) =>
                height !== undefined && setOptions({ ...options, height })
              }
              aria-label="Bar height"
            />
          </div>

          <div className="flex items-center justify-between border-t pt-3">
            <ToggleOption
              label="Show text below bars"
              checked={options.displayValue}
              onCheckedChange={(displayValue) => setOptions({ ...options, displayValue })}
            />
          </div>
        </section>

        <section aria-label="Barcode preview" className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs value={view} onValueChange={(v) => setView(v === 'svg' ? 'svg' : 'preview')}>
              <TabsList aria-label="Output mode" className="h-7">
                <TabsTrigger value="preview" className="text-xs">
                  Preview
                </TabsTrigger>
                <TabsTrigger value="svg" className="text-xs">
                  SVG Code
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!result.svg}
                onClick={() =>
                  downloadText(
                    result.svg,
                    `barcode-${options.format.toLowerCase()}.svg`,
                    'image/svg+xml',
                  )
                }
              >
                <Download aria-hidden />
                SVG
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!result.svg}
                onClick={handleDownloadPng}
              >
                <Download aria-hidden />
                PNG
              </Button>
            </div>
          </div>

          {result.error ? (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <ShieldAlert className="size-4 shrink-0" aria-hidden />
              {result.error}
            </p>
          ) : view === 'preview' ? (
            <div className="flex min-h-60 items-center justify-center overflow-x-auto rounded-md border bg-muted/30 p-6">
              {svgDataUri ? (
                <img
                  src={svgDataUri}
                  alt={`Generated ${options.format} barcode`}
                  className="max-w-full rounded shadow-xs"
                />
              ) : (
                <p className="text-sm text-muted-foreground">Enter barcode data to preview.</p>
              )}
            </div>
          ) : (
            <CodeEditor
              label="Barcode SVG"
              language="xml"
              value={result.svg}
              readOnly
              downloadFileName={`barcode-${options.format.toLowerCase()}.svg`}
              downloadMimeType="image/svg+xml"
              minHeightClassName="min-h-60"
            />
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
