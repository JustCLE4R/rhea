import { Coins, Dices, RefreshCw, ShieldAlert } from 'lucide-react';
import { useId, useState } from 'react';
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
  DEFAULT_INT_OPTIONS,
  DEFAULT_STRING_OPTIONS,
  DICE_SIDES,
  flipCoins,
  generateRandomIntegers,
  generateRandomStrings,
  rollDice,
  type DiceSides,
  type IntegerRangeOptions,
  type RandomStringOptions,
  type SortOrder,
  type StringPreset,
} from './logic';
import { toolMeta } from './meta';

const SORT_OPTIONS: readonly { value: SortOrder; label: string }[] = [
  { value: 'none', label: 'Random order' },
  { value: 'asc', label: 'Ascending' },
  { value: 'desc', label: 'Descending' },
];

const PRESET_OPTIONS: readonly { value: StringPreset; label: string }[] = [
  { value: 'base64url', label: 'Base64URL token' },
  { value: 'hex', label: 'Hexadecimal (0–9, a–f)' },
  { value: 'alphanumeric', label: 'Alphanumeric (A–Z, a–z, 0–9)' },
  { value: 'numeric', label: 'Digits only (0–9)' },
  { value: 'custom', label: 'Custom character set' },
];

const DICE_OPTIONS = DICE_SIDES.map((s) => ({ value: String(s), label: `d${s} (${s} sides)` }));

export default function RandomGeneratorTool() {
  const ids = useId();
  const [tab, setTab] = useState<'integers' | 'strings' | 'quick'>('integers');

  // Integers
  const [intOpts, setIntOpts] = useState<IntegerRangeOptions>(DEFAULT_INT_OPTIONS);
  const [minRaw, setMinRaw] = useState(String(DEFAULT_INT_OPTIONS.min));
  const [maxRaw, setMaxRaw] = useState(String(DEFAULT_INT_OPTIONS.max));
  const [intResult, setIntResult] = useState(() => generateRandomIntegers(DEFAULT_INT_OPTIONS));

  // Strings
  const [strOpts, setStrOpts] = useState<RandomStringOptions>(DEFAULT_STRING_OPTIONS);
  const [strResult, setStrResult] = useState(() => generateRandomStrings(DEFAULT_STRING_OPTIONS));

  // Quick coin / dice
  const [coinCount, setCoinCount] = useState(5);
  const [coinResult, setCoinResult] = useState(() => flipCoins(5));
  const [diceCount, setDiceCount] = useState(2);
  const [diceSides, setDiceSides] = useState<DiceSides>(6);
  const [diceResult, setDiceResult] = useState(() => rollDice(2, 6));

  function updateInt(next: IntegerRangeOptions) {
    setIntOpts(next);
    setIntResult(generateRandomIntegers(next));
  }

  function updateStr(next: RandomStringOptions) {
    setStrOpts(next);
    setStrResult(generateRandomStrings(next));
  }

  function reset() {
    setTab('integers');
    setMinRaw(String(DEFAULT_INT_OPTIONS.min));
    setMaxRaw(String(DEFAULT_INT_OPTIONS.max));
    updateInt(DEFAULT_INT_OPTIONS);
    updateStr(DEFAULT_STRING_OPTIONS);
    setCoinCount(5);
    setCoinResult(flipCoins(5));
    setDiceCount(2);
    setDiceSides(6);
    setDiceResult(rollDice(2, 6));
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
            if (tab === 'integers') updateInt(intOpts);
            else if (tab === 'strings') updateStr(strOpts);
            else {
              setCoinResult(flipCoins(coinCount));
              setDiceResult(rollDice(diceCount, diceSides));
            }
          }}
        >
          <RefreshCw aria-hidden />
          Regenerate
        </Button>
      }
    >
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v === 'strings' || v === 'quick' ? v : 'integers')}
        className="gap-4"
      >
        <TabsList aria-label="Generator mode">
          <TabsTrigger value="integers">Integers</TabsTrigger>
          <TabsTrigger value="strings">Tokens &amp; Strings</TabsTrigger>
          <TabsTrigger value="quick">Coin &amp; Dice</TabsTrigger>
        </TabsList>

        <TabsContent value="integers">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
            <section
              aria-label="Integer options"
              className="flex flex-col gap-4 rounded-lg border bg-card p-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-min`}>Minimum</Label>
                  <Input
                    id={`${ids}-min`}
                    type="number"
                    value={minRaw}
                    onChange={(e) => {
                      setMinRaw(e.target.value);
                      const parsed = Number(e.target.value);
                      if (e.target.value.trim() !== '' && Number.isFinite(parsed)) {
                        updateInt({ ...intOpts, min: parsed });
                      }
                    }}
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-max`}>Maximum</Label>
                  <Input
                    id={`${ids}-max`}
                    type="number"
                    value={maxRaw}
                    onChange={(e) => {
                      setMaxRaw(e.target.value);
                      const parsed = Number(e.target.value);
                      if (e.target.value.trim() !== '' && Number.isFinite(parsed)) {
                        updateInt({ ...intOpts, max: parsed });
                      }
                    }}
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${ids}-int-count`}>Count</Label>
                  <span className="font-mono text-sm tabular-nums">{intOpts.count}</span>
                </div>
                <Slider
                  id={`${ids}-int-count`}
                  min={1}
                  max={100}
                  step={1}
                  value={[intOpts.count]}
                  onValueChange={([count]) => count !== undefined && updateInt({ ...intOpts, count })}
                  aria-label="Number count"
                />
              </div>

              <div className="flex items-center justify-between gap-2 border-t pt-3">
                <Label htmlFor={`${ids}-dups`}>Allow duplicates</Label>
                <Switch
                  id={`${ids}-dups`}
                  checked={intOpts.allowDuplicates}
                  onCheckedChange={(allowDuplicates) => updateInt({ ...intOpts, allowDuplicates })}
                />
              </div>

              <SelectOption
                label="Sort"
                value={intOpts.sortOrder}
                options={SORT_OPTIONS}
                onValueChange={(sortOrder) => updateInt({ ...intOpts, sortOrder })}
                triggerClassName="w-40"
                className="justify-between"
              />
            </section>

            <section aria-label="Generated numbers" className="flex min-w-0 flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {intResult.numbers.length} number{intResult.numbers.length === 1 ? '' : 's'}
                </span>
                <CopyButton value={intResult.numbers.join(', ')} label="Copy all" />
              </div>

              {intResult.error ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  <ShieldAlert className="size-4 shrink-0" aria-hidden />
                  {intResult.error}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 rounded-lg border bg-card p-4">
                  {intResult.numbers.map((num, idx) => (
                    <span
                      key={`${idx}-${num}`}
                      className="rounded-md border bg-muted/40 px-3 py-1.5 font-mono text-sm tabular-nums select-all"
                    >
                      {num}
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>
        </TabsContent>

        <TabsContent value="strings">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
            <section
              aria-label="String options"
              className="flex flex-col gap-4 rounded-lg border bg-card p-4"
            >
              <SelectOption
                label="Preset"
                value={strOpts.preset}
                options={PRESET_OPTIONS}
                onValueChange={(preset) => updateStr({ ...strOpts, preset })}
                triggerClassName="w-48"
                className="justify-between"
              />

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${ids}-str-len`}>Length</Label>
                  <span className="font-mono text-sm tabular-nums">{strOpts.length}</span>
                </div>
                <Slider
                  id={`${ids}-str-len`}
                  min={4}
                  max={128}
                  step={1}
                  value={[strOpts.length]}
                  onValueChange={([length]) =>
                    length !== undefined && updateStr({ ...strOpts, length })
                  }
                  aria-label="String length"
                />
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${ids}-str-count`}>Count</Label>
                  <span className="font-mono text-sm tabular-nums">{strOpts.count}</span>
                </div>
                <Slider
                  id={`${ids}-str-count`}
                  min={1}
                  max={50}
                  step={1}
                  value={[strOpts.count]}
                  onValueChange={([count]) => count !== undefined && updateStr({ ...strOpts, count })}
                  aria-label="Number of strings"
                />
              </div>

              {strOpts.preset === 'custom' && (
                <div className="flex flex-col gap-1.5 border-t pt-3">
                  <Label htmlFor={`${ids}-charset`}>Custom characters</Label>
                  <Input
                    id={`${ids}-charset`}
                    value={strOpts.customCharset}
                    onChange={(e) => updateStr({ ...strOpts, customCharset: e.target.value })}
                    className="font-mono text-xs"
                    spellCheck={false}
                  />
                </div>
              )}
            </section>

            <section aria-label="Generated tokens" className="flex min-w-0 flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {strResult.strings.length} token{strResult.strings.length === 1 ? '' : 's'}
                </span>
                <CopyButton value={strResult.strings.join('\n')} label="Copy all" />
              </div>

              {strResult.error ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  <ShieldAlert className="size-4 shrink-0" aria-hidden />
                  {strResult.error}
                </div>
              ) : (
                <ol className="flex flex-col divide-y rounded-lg border bg-card">
                  {strResult.strings.map((token, idx) => (
                    <li key={`${idx}-${token}`} className="flex items-center gap-3 px-3 py-2">
                      <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                        {idx + 1}
                      </span>
                      <code className="min-w-0 flex-1 font-mono text-sm break-all select-all">
                        {token}
                      </code>
                      <CopyButton value={token} variant="ghost" />
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </TabsContent>

        <TabsContent value="quick">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section aria-label="Coin flipper" className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-medium">
                  <Coins className="size-4 text-muted-foreground" aria-hidden />
                  Coin Flipper
                </h2>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCoinResult(flipCoins(coinCount))}
                >
                  Flip {coinCount} coin{coinCount === 1 ? '' : 's'}
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <Label htmlFor={`${ids}-coins`}>Coins</Label>
                  <span className="font-mono tabular-nums">{coinCount}</span>
                </div>
                <Slider
                  id={`${ids}-coins`}
                  min={1}
                  max={25}
                  step={1}
                  value={[coinCount]}
                  onValueChange={([next]) => {
                    if (next !== undefined) {
                      setCoinCount(next);
                      setCoinResult(flipCoins(next));
                    }
                  }}
                  aria-label="Coins to flip"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {coinResult.flips.map((side, i) => (
                  <Badge
                    key={i}
                    variant={side === 'Heads' ? 'default' : 'secondary'}
                    className="font-mono"
                  >
                    {side}
                  </Badge>
                ))}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                Heads: {coinResult.heads} · Tails: {coinResult.tails}
              </p>
            </section>

            <section aria-label="Dice roller" className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-medium">
                  <Dices className="size-4 text-muted-foreground" aria-hidden />
                  Dice Roller ({diceCount}d{diceSides})
                </h2>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDiceResult(rollDice(diceCount, diceSides))}
                >
                  Roll {diceCount}d{diceSides}
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <SelectOption
                  label="Die"
                  value={String(diceSides)}
                  options={DICE_OPTIONS}
                  onValueChange={(val) => {
                    const num = Number(val) as DiceSides;
                    if (DICE_SIDES.includes(num)) {
                      setDiceSides(num);
                      setDiceResult(rollDice(diceCount, num));
                    }
                  }}
                  triggerClassName="w-36"
                />
                <div className="flex flex-1 flex-col gap-1.5 min-w-36">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <Label htmlFor={`${ids}-dice-n`}>Dice</Label>
                    <span className="font-mono tabular-nums">{diceCount}</span>
                  </div>
                  <Slider
                    id={`${ids}-dice-n`}
                    min={1}
                    max={20}
                    step={1}
                    value={[diceCount]}
                    onValueChange={([next]) => {
                      if (next !== undefined) {
                        setDiceCount(next);
                        setDiceResult(rollDice(next, diceSides));
                      }
                    }}
                    aria-label="Number of dice"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {diceResult.rolls.map((roll, i) => (
                  <span
                    key={i}
                    className="inline-flex size-9 items-center justify-center rounded-md border bg-muted/50 font-mono text-sm font-semibold tabular-nums"
                  >
                    {roll}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                Total: <strong className="text-foreground">{diceResult.total}</strong> · Min:{' '}
                {diceResult.min} · Max: {diceResult.max}
              </p>
            </section>
          </div>
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
