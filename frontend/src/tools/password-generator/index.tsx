import { RefreshCw, ShieldAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  AMBIGUOUS_CHARACTERS,
  DEFAULT_PASSWORD_OPTIONS,
  MAX_COUNT,
  MAX_LENGTH,
  MIN_COUNT,
  MIN_LENGTH,
  calculateEntropy,
  generatePasswords,
  getPoolSize,
  getStrength,
  type PasswordOptions,
} from './logic';
import { toolMeta } from './meta';

const DEFAULT_COUNT = 5;

const CHARSET_TOGGLES: { key: 'uppercase' | 'lowercase' | 'numbers' | 'symbols'; label: string; sample: string }[] = [
  { key: 'uppercase', label: 'Uppercase', sample: 'A–Z' },
  { key: 'lowercase', label: 'Lowercase', sample: 'a–z' },
  { key: 'numbers', label: 'Numbers', sample: '0–9' },
  { key: 'symbols', label: 'Symbols', sample: '!@#$…' },
];

const STRENGTH_STYLES = [
  'border-destructive/30 bg-destructive/10 text-destructive',
  'border-destructive/30 bg-destructive/10 text-destructive',
  'border-warning/30 bg-warning/10 text-warning',
  'border-success/30 bg-success/10 text-success',
  'border-success/30 bg-success/10 text-success',
] as const;

export default function PasswordGeneratorTool() {
  const ids = useId();
  const [options, setOptions] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
  const [count, setCount] = useState(DEFAULT_COUNT);
  const [result, setResult] = useState(() => generatePasswords(DEFAULT_PASSWORD_OPTIONS, DEFAULT_COUNT));

  // Regenerate from event handlers (not effects) so each change produces exactly one new batch.
  function update(nextOptions: PasswordOptions, nextCount: number) {
    setOptions(nextOptions);
    setCount(nextCount);
    setResult(generatePasswords(nextOptions, nextCount));
  }

  const entropy = calculateEntropy(options.length, getPoolSize(options));
  const strength = getStrength(entropy);

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => update(DEFAULT_PASSWORD_OPTIONS, DEFAULT_COUNT)}
      actions={
        <Button type="button" size="sm" onClick={() => update(options, count)} disabled={result.error !== null}>
          <RefreshCw aria-hidden />
          Regenerate
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <section aria-label="Options" className="flex flex-col gap-5 rounded-lg border bg-card p-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <Label htmlFor={`${ids}-length`}>Length</Label>
              <span className="font-mono text-sm tabular-nums">{options.length}</span>
            </div>
            <Slider
              id={`${ids}-length`}
              min={MIN_LENGTH}
              max={MAX_LENGTH}
              step={1}
              value={[options.length]}
              onValueChange={([length]) =>
                length !== undefined && update({ ...options, length }, count)
              }
              aria-label="Password length"
            />
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <Label htmlFor={`${ids}-count`}>How many</Label>
              <span className="font-mono text-sm tabular-nums">{count}</span>
            </div>
            <Slider
              id={`${ids}-count`}
              min={MIN_COUNT}
              max={MAX_COUNT}
              step={1}
              value={[count]}
              onValueChange={([next]) => next !== undefined && update(options, next)}
              aria-label="Number of passwords"
            />
          </div>

          <div className="flex flex-col gap-3 border-t pt-4">
            {CHARSET_TOGGLES.map(({ key, label, sample }) => (
              <div key={key} className="flex items-center justify-between gap-2">
                <Label htmlFor={`${ids}-${key}`} className="flex items-baseline gap-2">
                  {label}
                  <span className="font-mono text-xs text-muted-foreground">{sample}</span>
                </Label>
                <Switch
                  id={`${ids}-${key}`}
                  checked={options[key]}
                  onCheckedChange={(checked) => update({ ...options, [key]: checked }, count)}
                />
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 border-t pt-3">
              <Label htmlFor={`${ids}-ambiguous`} className="flex items-baseline gap-2">
                Exclude ambiguous
                <span className="font-mono text-xs text-muted-foreground">{AMBIGUOUS_CHARACTERS}</span>
              </Label>
              <Switch
                id={`${ids}-ambiguous`}
                checked={options.excludeAmbiguous}
                onCheckedChange={(excludeAmbiguous) => update({ ...options, excludeAmbiguous }, count)}
              />
            </div>
          </div>
        </section>

        <section aria-label="Generated passwords" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={cn('font-medium', STRENGTH_STYLES[strength.score])}>
                {strength.label}
              </Badge>
              <span className="text-xs text-muted-foreground tabular-nums">
                ~{Math.round(entropy)} bits of entropy
              </span>
            </div>
            <CopyButton
              value={result.passwords.join('\n')}
              label={result.passwords.length > 1 ? 'Copy all' : 'Copy'}
              successMessage={
                result.passwords.length > 1
                  ? `Copied ${result.passwords.length} passwords`
                  : 'Password copied'
              }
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
            <ol className="flex flex-col divide-y rounded-lg border bg-card">
              {result.passwords.map((password, index) => (
                <li key={`${index}-${password}`} className="flex items-center gap-3 px-3 py-2">
                  <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    {index + 1}
                  </span>
                  <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">{password}</code>
                  <CopyButton value={password} variant="ghost" successMessage="Password copied" />
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-muted-foreground">
            Generated locally with <code className="font-mono">crypto.getRandomValues</code>. Passwords are
            never stored or sent anywhere.
          </p>
        </section>
      </div>
    </ToolPageShell>
  );
}
