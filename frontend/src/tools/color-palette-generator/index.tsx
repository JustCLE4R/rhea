import { AlertCircle, Check, Dices } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  DEFAULT_BASE_HEX,
  buildCssVariablesExport,
  convertColor,
  generateHarmonyPalette,
  generateRandomColorHex,
  generateShadeScale,
  hexToRgb,
  parseColorString,
  type CssExportFormat,
  type HarmonyType,
  type RgbColor,
  type SwatchItem,
} from './logic';
import { toolMeta } from './meta';

const HARMONY_OPTIONS: readonly SelectOptionItem<HarmonyType>[] = [
  { value: 'complementary', label: 'Complementary' },
  { value: 'analogous', label: 'Analogous' },
  { value: 'triadic', label: 'Triadic' },
  { value: 'split-complementary', label: 'Split-Complementary' },
  { value: 'monochromatic', label: 'Monochromatic' },
];

const CSS_FORMAT_OPTIONS: readonly SelectOptionItem<CssExportFormat>[] = [
  { value: 'hex', label: 'HEX (#rrggbb)' },
  { value: 'oklch', label: 'OKLCH (oklch(...))' },
  { value: 'hsl', label: 'HSL (hsl(...))' },
];

const INITIAL_RGB: RgbColor = hexToRgb(DEFAULT_BASE_HEX) ?? { r: 99, g: 102, b: 241 };

export default function ColorPaletteGeneratorTool() {
  const pickerId = useId();
  const colorInputId = useId();
  const prefixInputId = useId();

  const [baseRgb, setBaseRgb] = useState<RgbColor>(INITIAL_RGB);
  const [rawInput, setRawInput] = useState(DEFAULT_BASE_HEX);
  const [inputError, setInputError] = useState<string | null>(null);
  const [harmony, setHarmony] = useState<HarmonyType>('analogous');
  const [cssPrefix, setCssPrefix] = useState('primary');
  const [cssFormat, setCssFormat] = useState<CssExportFormat>('hex');
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  const conversion = useMemo(() => convertColor(baseRgb), [baseRgb]);
  const harmonySwatches = useMemo(
    () => generateHarmonyPalette(baseRgb, harmony),
    [baseRgb, harmony],
  );
  const shadeSwatches = useMemo(() => generateShadeScale(baseRgb), [baseRgb]);
  const cssExport = useMemo(
    () => buildCssVariablesExport(cssPrefix, shadeSwatches, harmonySwatches, cssFormat),
    [cssPrefix, shadeSwatches, harmonySwatches, cssFormat],
  );

  function handleTextChange(next: string) {
    setRawInput(next);
    const parsed = parseColorString(next);
    if (parsed.rgb) {
      setBaseRgb(parsed.rgb);
      setInputError(null);
    } else {
      setInputError(parsed.error);
    }
  }

  function handlePickerChange(hex: string) {
    const rgb = hexToRgb(hex);
    if (rgb) {
      setBaseRgb(rgb);
      setRawInput(hex.toLowerCase());
      setInputError(null);
    }
  }

  function handleRandomColor() {
    const hex = generateRandomColorHex();
    const rgb = hexToRgb(hex);
    if (rgb) {
      setBaseRgb(rgb);
      setRawInput(hex);
      setInputError(null);
    }
  }

  function handleReset() {
    setBaseRgb(INITIAL_RGB);
    setRawInput(DEFAULT_BASE_HEX);
    setInputError(null);
    setHarmony('analogous');
    setCssPrefix('primary');
    setCssFormat('hex');
  }

  async function handleSwatchCopy(swatch: SwatchItem) {
    try {
      await navigator.clipboard.writeText(swatch.hex);
      setCopiedHex(swatch.hex);
      toast.success(`Copied ${swatch.hex}`);
      setTimeout(() => {
        setCopiedHex((prev) => (prev === swatch.hex ? null : prev));
      }, 1200);
    } catch {
      toast.error('Could not access the clipboard.');
    }
  }

  const formatRows = [
    { label: 'HEX', value: conversion.hex },
    { label: 'RGB', value: conversion.rgbCss },
    { label: 'HSL', value: conversion.hslCss },
    { label: 'HSV', value: conversion.hsvCss },
    { label: 'OKLCH', value: conversion.oklchCss },
  ];

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        {/* Color Input & Picker Bar */}
        <div className="rounded-lg border bg-card p-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-end">
            <div className="flex items-center gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={pickerId} className="text-xs text-muted-foreground">
                  Picker
                </Label>
                <input
                  id={pickerId}
                  type="color"
                  value={conversion.hex}
                  onChange={(e) => handlePickerChange(e.target.value)}
                  aria-label="Pick base color"
                  className="h-9 w-14 cursor-pointer rounded-md border bg-transparent p-0.5"
                />
              </div>
              <div
                className="mt-5 flex h-9 items-center rounded-md border px-3 font-mono text-xs font-medium shadow-xs"
                style={{
                  backgroundColor: conversion.hex,
                  color: conversion.isLight ? '#0f172a' : '#f8fafc',
                }}
              >
                {conversion.hex}
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor={colorInputId} className="text-xs text-muted-foreground">
                Paste HEX, RGB, HSL, HSV, or OKLCH
              </Label>
              <Input
                id={colorInputId}
                value={rawInput}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder="#6366f1, rgb(99, 102, 241), oklch(0.585 0.204 277.1)"
                spellCheck={false}
                aria-invalid={inputError ? true : undefined}
                className="font-mono text-sm"
              />
            </div>

            <Button type="button" variant="outline" onClick={handleRandomColor}>
              <Dices aria-hidden />
              Random color
            </Button>
          </div>

          {inputError && (
            <p
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{inputError}</span>
            </p>
          )}

          {/* Live Color Space Conversions */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {formatRows.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    {item.label}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTextChange(item.value)}
                    title="Load into editor"
                    className="block max-w-full truncate text-left font-mono text-xs text-foreground hover:underline"
                  >
                    {item.value}
                  </button>
                </div>
                <CopyButton
                  value={item.value}
                  variant="ghost"
                  successMessage={`Copied ${item.label}`}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Harmonious Palette Section */}
        <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Harmonious Palette</h2>
              <p className="text-xs text-muted-foreground">
                Click any swatch to copy its HEX code.
              </p>
            </div>
            <SelectOption
              label="Harmony"
              value={harmony}
              options={HARMONY_OPTIONS}
              onValueChange={setHarmony}
              triggerClassName="w-48"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {harmonySwatches.map((swatch, idx) => {
              const isCopied = copiedHex === swatch.hex;
              return (
                <button
                  key={`${swatch.label}-${idx}`}
                  type="button"
                  onClick={() => void handleSwatchCopy(swatch)}
                  style={{
                    backgroundColor: swatch.hex,
                    color: swatch.isLight ? '#0f172a' : '#f8fafc',
                  }}
                  aria-label={`Copy ${swatch.label} color ${swatch.hex}`}
                  className="group flex h-24 flex-col justify-between rounded-lg border p-3 text-left shadow-xs transition-transform hover:scale-[1.02] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="flex items-center justify-between text-xs font-medium opacity-90">
                    <span>{swatch.label}</span>
                    {isCopied && <Check className="size-3.5" aria-hidden />}
                  </span>
                  <span className="font-mono text-xs font-semibold">{swatch.hex}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Tailwind 50–950 Shade Scale */}
        <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <div>
            <h2 className="text-sm font-semibold">Shade Scale (50–950)</h2>
            <p className="text-xs text-muted-foreground">
              Perceptually uniform OKLCH lightness ramp matching Tailwind CSS stops. Click a shade
              to copy.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11">
            {shadeSwatches.map((swatch) => {
              const isCopied = copiedHex === swatch.hex;
              return (
                <button
                  key={swatch.label}
                  type="button"
                  onClick={() => void handleSwatchCopy(swatch)}
                  style={{
                    backgroundColor: swatch.hex,
                    color: swatch.isLight ? '#0f172a' : '#f8fafc',
                  }}
                  aria-label={`Copy shade ${swatch.label} (${swatch.hex})`}
                  className={cn(
                    'flex h-20 flex-col justify-between rounded-md border p-2 text-left transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  )}
                >
                  <span className="flex items-center justify-between text-[11px] font-semibold">
                    <span>{swatch.label}</span>
                    {isCopied && <Check className="size-3" aria-hidden />}
                  </span>
                  <span className="font-mono text-[11px]">{swatch.hex}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* CSS Custom Properties Export */}
        <section className="flex flex-col gap-3">
          <OptionsBar>
            <div className="flex items-center gap-2">
              <Label htmlFor={prefixInputId} className="text-sm text-muted-foreground">
                Token name
              </Label>
              <Input
                id={prefixInputId}
                value={cssPrefix}
                onChange={(e) => setCssPrefix(e.target.value)}
                placeholder="primary"
                className="h-8 w-36 font-mono text-xs"
              />
            </div>
            <SelectOption
              label="CSS value format"
              value={cssFormat}
              options={CSS_FORMAT_OPTIONS}
              onValueChange={setCssFormat}
              triggerClassName="w-44"
            />
          </OptionsBar>

          <CodeEditor
            label="CSS Custom Properties"
            value={cssExport}
            language="css"
            readOnly
            downloadFileName={`${cssPrefix.trim() || 'primary'}-palette.css`}
            downloadMimeType="text/css"
            minHeightClassName="min-h-64"
          />
        </section>
      </div>
    </ToolPageShell>
  );
}
