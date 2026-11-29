import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatNumber } from '@/lib/format';
import {
  addSubtractFromDate,
  calculateDateDifference,
  calculateExactAge,
  formatUtcYmd,
  type DateOffsetUnit,
} from './logic';
import { toolMeta } from './meta';

const OP_OPTIONS: readonly { value: 'add' | 'subtract'; label: string }[] = [
  { value: 'add', label: 'Add (+)' },
  { value: 'subtract', label: 'Subtract (−)' },
];

const UNIT_OPTIONS: readonly { value: DateOffsetUnit; label: string }[] = [
  { value: 'days', label: 'Calendar days' },
  { value: 'business-days', label: 'Business days (Mon–Fri)' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'months', label: 'Months' },
  { value: 'years', label: 'Years' },
];

function initialTodayIso(): string {
  const d = new Date();
  return formatUtcYmd(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

export default function DateCalculatorTool() {
  const diffStartId = useId();
  const diffEndId = useId();
  const offsetStartId = useId();
  const offsetAmtId = useId();
  const birthId = useId();

  const [tab, setTab] = useState<'diff' | 'offset' | 'age'>('diff');

  // Lazy initializers — never setState in useEffect
  const [diffStart, setDiffStart] = useState(() => initialTodayIso());
  const [diffEnd, setDiffEnd] = useState(() => {
    const d = new Date();
    return formatUtcYmd(Date.UTC(d.getFullYear(), d.getMonth() + 3, d.getDate()));
  });

  const [offsetStart, setOffsetStart] = useState(() => initialTodayIso());
  const [offsetOp, setOffsetOp] = useState<'add' | 'subtract'>('add');
  const [offsetAmount, setOffsetAmount] = useState('30');
  const [offsetUnit, setOffsetUnit] = useState<DateOffsetUnit>('days');

  const [birthDate, setBirthDate] = useState('1998-06-15');

  const diffResult = useMemo(
    () => calculateDateDifference(diffStart, diffEnd),
    [diffStart, diffEnd],
  );

  const offsetResult = useMemo(
    () => addSubtractFromDate(offsetStart, offsetOp, Number(offsetAmount), offsetUnit),
    [offsetStart, offsetOp, offsetAmount, offsetUnit],
  );

  const ageResult = useMemo(() => calculateExactAge(birthDate), [birthDate]);

  function handleReset() {
    const today = initialTodayIso();
    setTab('diff');
    setDiffStart(today);
    setDiffEnd(today);
    setOffsetStart(today);
    setOffsetOp('add');
    setOffsetAmount('30');
    setOffsetUnit('days');
    setBirthDate('1998-06-15');
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === 'diff' || v === 'offset' || v === 'age') setTab(v);
        }}
        className="flex flex-col gap-5"
      >
        <TabsList>
          <TabsTrigger value="diff">Date Difference</TabsTrigger>
          <TabsTrigger value="offset">Add / Subtract Duration</TabsTrigger>
          <TabsTrigger value="age">Exact Age & Birthday</TabsTrigger>
        </TabsList>

        {/* MODE A: DIFFERENCE */}
        <TabsContent value="diff" className="mt-0 flex flex-col gap-4">
          <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={diffStartId}>Start date</Label>
              <Input
                id={diffStartId}
                type="date"
                value={diffStart}
                onChange={(e) => setDiffStart(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={diffEndId}>End date</Label>
              <Input
                id={diffEndId}
                type="date"
                value={diffEnd}
                onChange={(e) => setDiffEnd(e.target.value)}
              />
            </div>
          </div>

          {diffResult?.error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {diffResult.error}
            </div>
          ) : (
            diffResult && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Calendar Span</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {diffResult.years}y {diffResult.months}m {diffResult.days}d
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Total Calendar Days</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {formatNumber(diffResult.totalDays)} days
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Weeks + Days</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {formatNumber(diffResult.fullWeeks)}w {diffResult.remainingDaysAfterWeeks}d
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Business Days (Mon–Fri)</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {formatNumber(diffResult.businessDays)} weekdays
                  </p>
                </div>
              </div>
            )
          )}
        </TabsContent>

        {/* MODE B: ADD / SUBTRACT */}
        <TabsContent value="offset" className="mt-0 flex flex-col gap-4">
          <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={offsetStartId}>Start date</Label>
              <Input
                id={offsetStartId}
                type="date"
                value={offsetStart}
                onChange={(e) => setOffsetStart(e.target.value)}
              />
            </div>

            <SelectOption
              label="Action"
              value={offsetOp}
              options={OP_OPTIONS}
              onValueChange={setOffsetOp}
              triggerClassName="w-full"
              className="flex-col items-stretch gap-1.5"
            />

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={offsetAmtId}>Amount</Label>
              <Input
                id={offsetAmtId}
                type="number"
                min={0}
                max={100000}
                value={offsetAmount}
                onChange={(e) => setOffsetAmount(e.target.value)}
              />
            </div>

            <SelectOption
              label="Unit"
              value={offsetUnit}
              options={UNIT_OPTIONS}
              onValueChange={setOffsetUnit}
              triggerClassName="w-full"
              className="flex-col items-stretch gap-1.5"
            />
          </div>

          {offsetResult?.error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {offsetResult.error}
            </div>
          ) : (
            offsetResult && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                <div>
                  <p className="text-xs text-muted-foreground">Resulting Date (UTC)</p>
                  <p className="mt-1 text-lg font-semibold">{offsetResult.readable}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {offsetResult.resultIso}
                  </p>
                </div>
                <CopyButton value={offsetResult.resultIso} label="Copy ISO date" />
              </div>
            )
          )}
        </TabsContent>

        {/* MODE C: EXACT AGE */}
        <TabsContent value="age" className="mt-0 flex flex-col gap-4">
          <div className="rounded-lg border bg-card p-4">
            <div className="flex max-w-xs flex-col gap-1.5">
              <Label htmlFor={birthId}>Date of birth</Label>
              <Input
                id={birthId}
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
              />
            </div>
          </div>

          {ageResult?.error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {ageResult.error}
            </div>
          ) : (
            ageResult && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Exact Age</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {ageResult.years}y {ageResult.months}m {ageResult.days}d
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Total Days Lived</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {formatNumber(ageResult.totalDaysLived)} days
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Day Born</p>
                  <p className="mt-1 text-base font-semibold">{ageResult.bornWeekday}</p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Next Birthday</p>
                  <p className="mt-1 font-mono text-base font-semibold">
                    {ageResult.daysUntilNextBirthday === 0
                      ? 'Today'
                      : `in ${formatNumber(ageResult.daysUntilNextBirthday)} days`}
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {ageResult.nextBirthdayIso}
                  </p>
                </div>
              </div>
            )
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
