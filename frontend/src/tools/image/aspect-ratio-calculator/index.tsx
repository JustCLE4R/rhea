import { AlertCircle, ArrowLeftRight } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RESOLUTION_PRESETS,
  analyzeAspectRatio,
  solveProportionalHeight,
  solveProportionalWidth,
} from './logic';
import { toolMeta } from './meta';

export default function AspectRatioCalculatorTool() {
  const srcWId = useId();
  const srcHId = useId();
  const scaleWId = useId();
  const scaleHId = useId();

  const [widthRaw, setWidthRaw] = useState('1920');
  const [heightRaw, setHeightRaw] = useState('1080');
  const [scaledW, setScaledW] = useState('1280');
  const [scaledH, setScaledH] = useState('720');

  const analysis = useMemo(
    () => analyzeAspectRatio(Number(widthRaw), Number(heightRaw)),
    [widthRaw, heightRaw],
  );

  function syncScaledFromNewRatio(nextW: number, nextH: number) {
    const nextAnalysis = analyzeAspectRatio(nextW, nextH);
    if (!nextAnalysis.error && Number(scaledW) > 0) {
      const solved = solveProportionalHeight(
        nextAnalysis.ratioW,
        nextAnalysis.ratioH,
        Number(scaledW),
      );
      if (solved !== null) setScaledH(String(solved));
    }
  }

  function handleSourceWidthChange(val: string) {
    setWidthRaw(val);
    syncScaledFromNewRatio(Number(val), Number(heightRaw));
  }

  function handleSourceHeightChange(val: string) {
    setHeightRaw(val);
    syncScaledFromNewRatio(Number(widthRaw), Number(val));
  }

  function handleSwap() {
    const nextW = heightRaw;
    const nextH = widthRaw;
    setWidthRaw(nextW);
    setHeightRaw(nextH);
    syncScaledFromNewRatio(Number(nextW), Number(nextH));
  }

  function handleScaledWidthChange(val: string) {
    setScaledW(val);
    if (!analysis.error) {
      const solved = solveProportionalHeight(analysis.ratioW, analysis.ratioH, Number(val));
      if (solved !== null) setScaledH(String(solved));
    }
  }

  function handleScaledHeightChange(val: string) {
    setScaledH(val);
    if (!analysis.error) {
      const solved = solveProportionalWidth(analysis.ratioW, analysis.ratioH, Number(val));
      if (solved !== null) setScaledW(String(solved));
    }
  }

  function handlePresetClick(w: number, h: number) {
    setWidthRaw(String(w));
    setHeightRaw(String(h));
    setScaledW(String(Math.round(w / 2)));
    setScaledH(String(Math.round(h / 2)));
  }

  function handleReset() {
    setWidthRaw('1920');
    setHeightRaw('1080');
    setScaledW('1280');
    setScaledH('720');
  }

  // Compute bounded visual preview box (max 220px × 180px)
  const previewBox = useMemo(() => {
    if (analysis.error || analysis.ratioW <= 0 || analysis.ratioH <= 0) {
      return { w: 160, h: 90 };
    }
    const maxW = 240;
    const maxH = 180;
    const r = analysis.ratioW / analysis.ratioH;
    let w = maxW;
    let h = w / r;
    if (h > maxH) {
      h = maxH;
      w = h * r;
    }
    return { w: Math.max(24, Math.round(w)), h: Math.max(24, Math.round(h)) };
  }, [analysis]);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        {/* Common Presets */}
        <section className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
          <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Common Video & Social Presets
          </div>
          <div className="flex flex-wrap gap-2">
            {RESOLUTION_PRESETS.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handlePresetClick(preset.width, preset.height)}
                className="gap-1.5"
              >
                <span>{preset.label}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {preset.width}×{preset.height}
                </span>
              </Button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Source Dimensions + Proportional Solver */}
          <div className="flex flex-col gap-5 rounded-lg border bg-card p-5">
            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">1. Source Dimensions</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={srcWId} className="text-xs text-muted-foreground">
                    Width (px)
                  </Label>
                  <Input
                    id={srcWId}
                    type="number"
                    min={1}
                    value={widthRaw}
                    onChange={(e) => handleSourceWidthChange(e.target.value)}
                    aria-invalid={analysis.error ? true : undefined}
                    className="font-mono"
                  />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSwap}
                  aria-label="Swap width and height"
                >
                  <ArrowLeftRight aria-hidden />
                  Swap
                </Button>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={srcHId} className="text-xs text-muted-foreground">
                    Height (px)
                  </Label>
                  <Input
                    id={srcHId}
                    type="number"
                    min={1}
                    value={heightRaw}
                    onChange={(e) => handleSourceHeightChange(e.target.value)}
                    aria-invalid={analysis.error ? true : undefined}
                    className="font-mono"
                  />
                </div>
              </div>

              {analysis.error && (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <AlertCircle className="size-4 shrink-0" aria-hidden />
                  <span>{analysis.error}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t pt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  2. Proportional Calculator{' '}
                  {!analysis.error && (
                    <span className="font-mono text-xs font-normal text-muted-foreground">
                      (locked to {analysis.ratioLabel})
                    </span>
                  )}
                </h2>
                {scaledW && scaledH && !analysis.error && (
                  <CopyButton
                    value={`${scaledW}x${scaledH}`}
                    label="Copy W×H"
                    size="sm"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={scaleWId} className="text-xs text-muted-foreground">
                    Target Width (px)
                  </Label>
                  <Input
                    id={scaleWId}
                    type="number"
                    min={1}
                    disabled={Boolean(analysis.error)}
                    value={scaledW}
                    onChange={(e) => handleScaledWidthChange(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={scaleHId} className="text-xs text-muted-foreground">
                    Target Height (px)
                  </Label>
                  <Input
                    id={scaleHId}
                    type="number"
                    min={1}
                    disabled={Boolean(analysis.error)}
                    value={scaledH}
                    onChange={(e) => handleScaledHeightChange(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Results + Proportional Box Preview */}
          <div className="flex flex-col justify-between gap-5 rounded-lg border bg-card p-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-md border bg-muted/30 p-3">
                <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Reduced Ratio
                </div>
                <div className="mt-1 font-mono text-2xl font-bold">{analysis.ratioLabel}</div>
              </div>

              <div className="rounded-md border bg-muted/30 p-3">
                <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Decimal
                </div>
                <div className="mt-1 font-mono text-2xl font-bold">
                  {analysis.error ? '—' : `${analysis.decimalRatio}:1`}
                </div>
              </div>

              <div className="col-span-2 rounded-md border bg-muted/30 p-3 sm:col-span-1">
                <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Megapixels
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold">
                    {analysis.error ? '—' : `${analysis.megapixels} MP`}
                  </span>
                  {!analysis.error && (
                    <Badge variant="secondary" className="capitalize">
                      {analysis.orientation}
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            {/* Proportional Visual Box Preview */}
            <div className="flex min-h-52 items-center justify-center rounded-md border bg-muted/20 p-4">
              <div
                style={{ width: previewBox.w, height: previewBox.h }}
                className="flex flex-col items-center justify-center rounded-md border-2 border-primary bg-primary/10 px-2 text-center shadow-xs transition-all"
              >
                <span className="font-mono text-sm font-bold text-foreground">
                  {analysis.ratioLabel}
                </span>
                {!analysis.error && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {Math.round(Number(widthRaw))} × {Math.round(Number(heightRaw))}
                  </span>
                )}
              </div>
            </div>

            {/* Copyable CSS Snippets */}
            {!analysis.error && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      CSS Property
                    </div>
                    <div className="truncate font-mono text-xs">{analysis.cssRule}</div>
                  </div>
                  <CopyButton value={analysis.cssRule} variant="ghost" />
                </div>

                <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Padding-Top Ratio
                    </div>
                    <div className="truncate font-mono text-xs">
                      padding-top: {analysis.paddingBottomPercent};
                    </div>
                  </div>
                  <CopyButton
                    value={`padding-top: ${analysis.paddingBottomPercent};`}
                    variant="ghost"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ToolPageShell>
  );
}
