import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  DEFAULT_BACKGROUND,
  DEFAULT_FOREGROUND,
  evaluateWcagContrast,
} from './logic';
import { toolMeta } from './meta';

interface CriterionCardProps {
  title: string;
  subtitle: string;
  threshold: string;
  passed: boolean;
}

function CriterionCard({ title, subtitle, threshold, passed }: CriterionCardProps) {
  const Icon = passed ? CheckCircle2 : XCircle;
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 rounded-lg border p-3.5',
        passed
          ? 'border-emerald-500/30 bg-emerald-500/5 dark:border-emerald-400/30 dark:bg-emerald-500/10'
          : 'border-destructive/30 bg-destructive/5 dark:bg-destructive/10',
      )}
    >
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">
          {subtitle} · <span className="font-mono">≥ {threshold}</span>
        </div>
      </div>
      <Badge
        variant={passed ? 'secondary' : 'destructive'}
        className={cn(
          'shrink-0 gap-1.5 px-2.5 py-1 text-xs font-semibold',
          passed &&
            'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        <span>{passed ? 'Pass' : 'Fail'}</span>
      </Badge>
    </div>
  );
}

export default function WcagContrastCheckerTool() {
  const fgInputId = useId();
  const fgPickerId = useId();
  const bgInputId = useId();
  const bgPickerId = useId();

  const [foreground, setForeground] = useState(DEFAULT_FOREGROUND);
  const [background, setBackground] = useState(DEFAULT_BACKGROUND);

  const evaluation = useMemo(
    () => evaluateWcagContrast(foreground, background),
    [foreground, background],
  );

  function handleSwap() {
    setForeground(background);
    setBackground(foreground);
  }

  function handleReset() {
    setForeground(DEFAULT_FOREGROUND);
    setBackground(DEFAULT_BACKGROUND);
  }

  const GradeIcon =
    evaluation.overallGrade === 'AAA' || evaluation.overallGrade === 'AA'
      ? CheckCircle2
      : evaluation.overallGrade === 'AA Large'
        ? AlertTriangle
        : XCircle;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        {/* Color Controls + Swap */}
        <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-4 md:grid-cols-[1fr_auto_1fr] md:items-start">
          {/* Foreground */}
          <div className="flex flex-col gap-2">
            <Label htmlFor={fgInputId} className="text-sm font-medium">
              Foreground (Text / Icon)
            </Label>
            <div className="flex items-center gap-2">
              <input
                id={fgPickerId}
                type="color"
                value={evaluation.foregroundHex}
                onChange={(e) => setForeground(e.target.value)}
                aria-label="Pick foreground color"
                className="h-9 w-12 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
              />
              <Input
                id={fgInputId}
                value={foreground}
                onChange={(e) => setForeground(e.target.value)}
                placeholder="#1e293b"
                spellCheck={false}
                aria-invalid={evaluation.foregroundError ? true : undefined}
                className="font-mono text-sm"
              />
              <CopyButton value={evaluation.foregroundHex} />
            </div>
            {evaluation.foregroundError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertCircle className="size-3.5 shrink-0" aria-hidden />
                <span>{evaluation.foregroundError}</span>
              </p>
            )}
          </div>

          {/* Swap Button */}
          <div className="flex justify-center md:pt-7">
            <Button
              type="button"
              variant="outline"
              onClick={handleSwap}
              aria-label="Swap foreground and background colors"
            >
              <ArrowLeftRight aria-hidden />
              Swap
            </Button>
          </div>

          {/* Background */}
          <div className="flex flex-col gap-2">
            <Label htmlFor={bgInputId} className="text-sm font-medium">
              Background (Surface)
            </Label>
            <div className="flex items-center gap-2">
              <input
                id={bgPickerId}
                type="color"
                value={evaluation.backgroundHex}
                onChange={(e) => setBackground(e.target.value)}
                aria-label="Pick background color"
                className="h-9 w-12 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
              />
              <Input
                id={bgInputId}
                value={background}
                onChange={(e) => setBackground(e.target.value)}
                placeholder="#ffffff"
                spellCheck={false}
                aria-invalid={evaluation.backgroundError ? true : undefined}
                className="font-mono text-sm"
              />
              <CopyButton value={evaluation.backgroundHex} />
            </div>
            {evaluation.backgroundError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertCircle className="size-3.5 shrink-0" aria-hidden />
                <span>{evaluation.backgroundError}</span>
              </p>
            )}
          </div>
        </div>

        {/* Contrast Score + Live Sample Preview */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left: Ratio & WCAG 2.1 Criteria */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4 rounded-lg border bg-card p-5">
              <div>
                <div className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  WCAG 2.1 Contrast Ratio
                </div>
                <div
                  className="mt-1 font-mono text-4xl font-bold tabular-nums"
                  aria-live="polite"
                >
                  {evaluation.formattedRatio}
                </div>
              </div>
              <Badge
                variant={evaluation.overallGrade === 'Fail' ? 'destructive' : 'secondary'}
                className={cn(
                  'gap-1.5 px-3 py-1.5 text-sm font-semibold',
                  (evaluation.overallGrade === 'AAA' || evaluation.overallGrade === 'AA') &&
                    'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
                  evaluation.overallGrade === 'AA Large' &&
                    'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200',
                )}
              >
                <GradeIcon className="size-4" aria-hidden />
                <span>
                  {evaluation.overallGrade === 'Fail'
                    ? 'Fails WCAG'
                    : `Passes ${evaluation.overallGrade}`}
                </span>
              </Badge>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <CriterionCard
                title="Normal Text · AA"
                subtitle="Body copy (< 18pt / 24px)"
                threshold="4.5:1"
                passed={evaluation.aaNormal}
              />
              <CriterionCard
                title="Normal Text · AAA"
                subtitle="Enhanced readability"
                threshold="7.0:1"
                passed={evaluation.aaaNormal}
              />
              <CriterionCard
                title="Large Text · AA"
                subtitle="≥ 24px or ≥ 18.66px bold"
                threshold="3.0:1"
                passed={evaluation.aaLarge}
              />
              <CriterionCard
                title="Large Text · AAA"
                subtitle="Enhanced headings"
                threshold="4.5:1"
                passed={evaluation.aaaLarge}
              />
              <div className="sm:col-span-2">
                <CriterionCard
                  title="UI Components & Graphical Objects · AA (1.4.11)"
                  subtitle="Input borders, focus rings, icons, and chart series"
                  threshold="3.0:1"
                  passed={evaluation.aaUiComponents}
                />
              </div>
            </div>

            {/* Auto-suggest Nearest Passing Shade */}
            {evaluation.ratio !== null && (!evaluation.aaNormal || !evaluation.aaaNormal) && (
              <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="size-4 text-primary" aria-hidden />
                  <span>Nearest Accessible Foreground Suggestions</span>
                </div>

                {!evaluation.aaNormal && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3">
                    {evaluation.aaSuggestion ? (
                      <>
                        <div className="flex items-center gap-3">
                          <span
                            className="size-7 rounded border shadow-xs"
                            style={{ backgroundColor: evaluation.aaSuggestion.hex }}
                            aria-hidden
                          />
                          <div className="text-xs">
                            <div className="font-medium">
                              Pass AA Normal (≥ 4.5:1):{' '}
                              <span className="font-mono font-semibold">
                                {evaluation.aaSuggestion.hex}
                              </span>
                            </div>
                            <div className="text-muted-foreground">
                              Achieves {evaluation.aaSuggestion.formattedRatio}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CopyButton value={evaluation.aaSuggestion.hex} />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              if (evaluation.aaSuggestion) {
                                setForeground(evaluation.aaSuggestion.hex);
                              }
                            }}
                          >
                            Apply shade
                          </Button>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No foreground color can reach 4.5:1 against this background. Adjust the
                        background lightness.
                      </p>
                    )}
                  </div>
                )}

                {!evaluation.aaaNormal && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3">
                    {evaluation.aaaSuggestion ? (
                      <>
                        <div className="flex items-center gap-3">
                          <span
                            className="size-7 rounded border shadow-xs"
                            style={{ backgroundColor: evaluation.aaaSuggestion.hex }}
                            aria-hidden
                          />
                          <div className="text-xs">
                            <div className="font-medium">
                              Pass AAA Normal (≥ 7.0:1):{' '}
                              <span className="font-mono font-semibold">
                                {evaluation.aaaSuggestion.hex}
                              </span>
                            </div>
                            <div className="text-muted-foreground">
                              Achieves {evaluation.aaaSuggestion.formattedRatio}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CopyButton value={evaluation.aaaSuggestion.hex} />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              if (evaluation.aaaSuggestion) {
                                setForeground(evaluation.aaaSuggestion.hex);
                              }
                            }}
                          >
                            Apply shade
                          </Button>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        7.0:1 AAA is mathematically unreachable against {evaluation.backgroundHex}{' '}
                        (even pure black and pure white fall below 7:1). Lighten or darken the
                        background first.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Live Text & UI Component Preview */}
          <div
            className="flex flex-col justify-between gap-6 rounded-lg border p-6 shadow-xs transition-colors"
            style={{
              backgroundColor: evaluation.backgroundHex,
              color: evaluation.foregroundHex,
            }}
          >
            <div className="flex flex-col gap-3">
              <div className="text-xs font-semibold tracking-wider uppercase opacity-80">
                Live Typography & UI Preview
              </div>
              <h2 className="text-2xl leading-tight font-bold">
                Large Heading Sample (24px Bold)
              </h2>
              <p className="text-base leading-relaxed">
                Normal body text (16px regular). Good contrast ensures comfortable reading across
                low-brightness screens, outdoor glare, and color-vision differences without
                relying on hue alone.
              </p>
              <p className="text-sm leading-relaxed">
                Small caption and metadata text (14px) requires at least 4.5:1 for WCAG AA and
                7.0:1 for WCAG AAA compliance.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <span
                className="inline-flex items-center gap-2 rounded-md border-2 px-4 py-2 text-sm font-semibold"
                style={{ borderColor: evaluation.foregroundHex }}
              >
                <CheckCircle2 className="size-4" aria-hidden />
                UI Component Border (≥ 3:1)
              </span>
              <span
                className="inline-flex items-center rounded-md px-4 py-2 text-sm font-semibold"
                style={{
                  backgroundColor: evaluation.foregroundHex,
                  color: evaluation.backgroundHex,
                }}
              >
                Inverted Action Pill
              </span>
            </div>
          </div>
        </div>
      </div>
    </ToolPageShell>
  );
}
