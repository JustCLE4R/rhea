import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  calcPercentageChange,
  calcPercentOf,
  calcReversePercentage,
  calcWhatPercent,
} from './logic';
import { toolMeta } from './meta';

const REV_DIR_OPTIONS: readonly { value: 'increase' | 'decrease'; label: string }[] = [
  { value: 'increase', label: 'Increase (+%)' },
  { value: 'decrease', label: 'Decrease (−%)' },
];

export default function PercentageCalculatorTool() {
  const id = useId();

  // Card 1
  const [c1Pct, setC1Pct] = useState('15');
  const [c1Val, setC1Val] = useState('240');
  // Card 2
  const [c2Part, setC2Part] = useState('45');
  const [c2Whole, setC2Whole] = useState('180');
  // Card 3
  const [c3From, setC3From] = useState('80');
  const [c3To, setC3To] = useState('100');
  // Card 4
  const [c4Final, setC4Final] = useState('115');
  const [c4Pct, setC4Pct] = useState('15');
  const [c4Dir, setC4Dir] = useState<'increase' | 'decrease'>('increase');

  const r1 = useMemo(() => calcPercentOf(c1Pct, c1Val), [c1Pct, c1Val]);
  const r2 = useMemo(() => calcWhatPercent(c2Part, c2Whole), [c2Part, c2Whole]);
  const r3 = useMemo(() => calcPercentageChange(c3From, c3To), [c3From, c3To]);
  const r4 = useMemo(() => calcReversePercentage(c4Final, c4Pct, c4Dir), [c4Final, c4Pct, c4Dir]);

  function handleReset() {
    setC1Pct('15');
    setC1Val('240');
    setC2Part('45');
    setC2Whole('180');
    setC3From('80');
    setC3To('100');
    setC4Final('115');
    setC4Pct('15');
    setC4Dir('increase');
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="grid gap-4 md:grid-cols-2">
        {/* Card 1 */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">1. What is X% of Y?</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c1-x`}>Percentage (X%)</Label>
              <Input
                id={`${id}-c1-x`}
                value={c1Pct}
                onChange={(e) => setC1Pct(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c1-y`}>Value (Y)</Label>
              <Input
                id={`${id}-c1-y`}
                value={c1Val}
                onChange={(e) => setC1Val(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          {r1.error ? (
            <p role="alert" className="text-xs text-destructive">
              {r1.error}
            </p>
          ) : (
            r1.formatted && (
              <div className="mt-auto flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2.5">
                <span className="font-mono text-lg font-semibold">{r1.formatted}</span>
                <CopyButton value={r1.formatted} variant="ghost" />
              </div>
            )
          )}
        </section>

        {/* Card 2 */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">2. X is what % of Y?</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c2-x`}>Part (X)</Label>
              <Input
                id={`${id}-c2-x`}
                value={c2Part}
                onChange={(e) => setC2Part(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c2-y`}>Whole (Y)</Label>
              <Input
                id={`${id}-c2-y`}
                value={c2Whole}
                onChange={(e) => setC2Whole(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          {r2.error ? (
            <p role="alert" className="text-xs text-destructive">
              {r2.error}
            </p>
          ) : (
            r2.formatted && (
              <div className="mt-auto flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2.5">
                <span className="font-mono text-lg font-semibold">{r2.formatted}</span>
                <CopyButton value={r2.formatted} variant="ghost" />
              </div>
            )
          )}
        </section>

        {/* Card 3 */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">3. Percentage Increase / Decrease (X → Y)</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c3-x`}>From (X)</Label>
              <Input
                id={`${id}-c3-x`}
                value={c3From}
                onChange={(e) => setC3From(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c3-y`}>To (Y)</Label>
              <Input
                id={`${id}-c3-y`}
                value={c3To}
                onChange={(e) => setC3To(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          {r3.error ? (
            <p role="alert" className="text-xs text-destructive">
              {r3.error}
            </p>
          ) : (
            r3.formatted && (
              <div className="mt-auto flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2.5">
                <div>
                  <p className="font-mono text-lg font-semibold">{r3.formatted}</p>
                  {r3.detail && <p className="text-xs text-muted-foreground">{r3.detail}</p>}
                </div>
                <CopyButton value={r3.formatted} variant="ghost" />
              </div>
            )
          )}
        </section>

        {/* Card 4 */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">4. Reverse Percentage (Original Before Change)</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c4-f`}>Final value</Label>
              <Input
                id={`${id}-c4-f`}
                value={c4Final}
                onChange={(e) => setC4Final(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-c4-p`}>Rate (X%)</Label>
              <Input
                id={`${id}-c4-p`}
                value={c4Pct}
                onChange={(e) => setC4Pct(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex items-end">
              <SelectOption
                label="Type"
                value={c4Dir}
                options={REV_DIR_OPTIONS}
                onValueChange={setC4Dir}
                triggerClassName="w-36"
                className="flex-col items-stretch gap-1.5"
              />
            </div>
          </div>

          {r4.error ? (
            <p role="alert" className="text-xs text-destructive">
              {r4.error}
            </p>
          ) : (
            r4.formatted && (
              <div className="mt-auto flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2.5">
                <div>
                  <p className="font-mono text-lg font-semibold">{r4.formatted}</p>
                  {r4.detail && <p className="text-xs text-muted-foreground">{r4.detail}</p>}
                </div>
                <CopyButton value={r4.formatted} variant="ghost" />
              </div>
            )
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
