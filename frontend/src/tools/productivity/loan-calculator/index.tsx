import { ChevronDown, ChevronUp, Download } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadText } from '@/lib/download';
import { formatNumber } from '@/lib/format';
import {
  DEFAULT_COMPOUND_INPUTS,
  DEFAULT_LOAN_INPUTS,
  MAX_LOAN_YEARS,
  amortizationScheduleToCsv,
  calculateCompoundGrowth,
  calculateLoanAmortization,
  formatMoney2,
  type CompoundInputs,
  type CompoundingFrequency,
  type LoanInputs,
} from './logic';
import { toolMeta } from './meta';

const FREQ_OPTIONS: readonly { value: CompoundingFrequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly (12×/yr)' },
  { value: 'quarterly', label: 'Quarterly (4×/yr)' },
  { value: 'annually', label: 'Annually (1×/yr)' },
];

export default function LoanCalculatorTool() {
  const id = useId();
  const [tab, setTab] = useState<'loan' | 'compound'>('loan');

  const [loan, setLoan] = useState<LoanInputs>(DEFAULT_LOAN_INPUTS);
  const [showSchedule, setShowSchedule] = useState(false);

  const [compound, setCompound] = useState<CompoundInputs>(DEFAULT_COMPOUND_INPUTS);

  const loanResult = useMemo(() => calculateLoanAmortization(loan), [loan]);
  const compoundResult = useMemo(() => calculateCompoundGrowth(compound), [compound]);

  function handleReset() {
    setTab('loan');
    setLoan(DEFAULT_LOAN_INPUTS);
    setShowSchedule(false);
    setCompound(DEFAULT_COMPOUND_INPUTS);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === 'loan' || v === 'compound') setTab(v);
        }}
        className="flex flex-col gap-5"
      >
        <TabsList>
          <TabsTrigger value="loan">Loan / Mortgage</TabsTrigger>
          <TabsTrigger value="compound">Compound Interest</TabsTrigger>
        </TabsList>

        {/* TAB 1: LOAN / MORTGAGE */}
        <TabsContent value="loan" className="mt-0 flex flex-col gap-4">
          <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-lp`}>Loan amount ($)</Label>
              <Input
                id={`${id}-lp`}
                type="number"
                min={1}
                step="any"
                value={loan.principal}
                onChange={(e) => setLoan((p) => ({ ...p, principal: Number(e.target.value || 0) }))}
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-lr`}>Annual interest rate (%)</Label>
              <Input
                id={`${id}-lr`}
                type="number"
                min={0}
                max={100}
                step="any"
                value={loan.annualRatePercent}
                onChange={(e) =>
                  setLoan((p) => ({ ...p, annualRatePercent: Number(e.target.value || 0) }))
                }
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-ly`}>Term (years, max {MAX_LOAN_YEARS})</Label>
              <Input
                id={`${id}-ly`}
                type="number"
                min={1}
                max={MAX_LOAN_YEARS}
                value={loan.termYears}
                onChange={(e) => setLoan((p) => ({ ...p, termYears: Number(e.target.value || 0) }))}
                className="font-mono"
              />
            </div>
          </div>

          {loanResult.error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {loanResult.error}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex items-center justify-between rounded-lg border bg-card p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Monthly Payment</p>
                    <p className="mt-1 font-mono text-xl font-bold text-primary">
                      ${formatMoney2(loanResult.monthlyPayment)}
                    </p>
                  </div>
                  <CopyButton value={formatMoney2(loanResult.monthlyPayment)} variant="ghost" />
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Total Interest</p>
                  <p className="mt-1 font-mono text-xl font-semibold">
                    ${formatMoney2(loanResult.totalInterest)}
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">
                    Total Paid ({formatNumber(loanResult.schedule.length)} mos)
                  </p>
                  <p className="mt-1 font-mono text-xl font-semibold">
                    ${formatMoney2(loanResult.totalPaid)}
                  </p>
                </div>
              </div>

              <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-expanded={showSchedule}
                    onClick={() => setShowSchedule((s) => !s)}
                  >
                    {showSchedule ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
                    {showSchedule ? 'Hide' : 'Show'} Amortization Schedule (
                    {formatNumber(loanResult.schedule.length)} months)
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadText(
                        amortizationScheduleToCsv(loanResult.schedule),
                        'amortization-schedule.csv',
                        'text/csv',
                      )
                    }
                  >
                    <Download aria-hidden />
                    Export CSV
                  </Button>
                </div>

                {showSchedule && (
                  <div className="max-h-96 overflow-auto rounded-md border">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 border-b bg-muted text-right text-xs text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">Month</th>
                          <th className="px-3 py-2 font-medium">Payment</th>
                          <th className="px-3 py-2 font-medium">Principal</th>
                          <th className="px-3 py-2 font-medium">Interest</th>
                          <th className="px-3 py-2 font-medium">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y font-mono text-xs tabular-nums">
                        {loanResult.schedule.map((row) => (
                          <tr key={row.month}>
                            <td className="px-3 py-1.5 text-left text-muted-foreground">
                              #{row.month}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              ${formatMoney2(row.payment)}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              ${formatMoney2(row.principalPaid)}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              ${formatMoney2(row.interestPaid)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-medium">
                              ${formatMoney2(row.remainingBalance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </TabsContent>

        {/* TAB 2: COMPOUND INTEREST */}
        <TabsContent value="compound" className="mt-0 flex flex-col gap-4">
          <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-cp`}>Initial principal ($)</Label>
              <Input
                id={`${id}-cp`}
                type="number"
                min={0}
                step="any"
                value={compound.principal}
                onChange={(e) =>
                  setCompound((p) => ({ ...p, principal: Number(e.target.value || 0) }))
                }
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-cm`}>Monthly contribution ($)</Label>
              <Input
                id={`${id}-cm`}
                type="number"
                min={0}
                step="any"
                value={compound.monthlyContribution}
                onChange={(e) =>
                  setCompound((p) => ({ ...p, monthlyContribution: Number(e.target.value || 0) }))
                }
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-cr`}>Annual return (%)</Label>
              <Input
                id={`${id}-cr`}
                type="number"
                min={0}
                max={100}
                step="any"
                value={compound.annualRatePercent}
                onChange={(e) =>
                  setCompound((p) => ({ ...p, annualRatePercent: Number(e.target.value || 0) }))
                }
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-cy`}>Years (1–{MAX_LOAN_YEARS})</Label>
              <Input
                id={`${id}-cy`}
                type="number"
                min={1}
                max={MAX_LOAN_YEARS}
                value={compound.years}
                onChange={(e) => setCompound((p) => ({ ...p, years: Number(e.target.value || 0) }))}
                className="font-mono"
              />
            </div>

            <div className="flex items-end">
              <SelectOption
                label="Compounding"
                value={compound.frequency}
                options={FREQ_OPTIONS}
                onValueChange={(frequency) => setCompound((p) => ({ ...p, frequency }))}
                triggerClassName="w-44"
                className="flex-col items-stretch gap-1.5"
              />
            </div>
          </div>

          {compoundResult.error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {compoundResult.error}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex items-center justify-between rounded-lg border bg-card p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Final Balance</p>
                    <p className="mt-1 font-mono text-xl font-bold text-primary">
                      ${formatMoney2(compoundResult.finalBalance)}
                    </p>
                  </div>
                  <CopyButton value={formatMoney2(compoundResult.finalBalance)} variant="ghost" />
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Total Contributed</p>
                  <p className="mt-1 font-mono text-xl font-semibold">
                    ${formatMoney2(compoundResult.totalContributed)}
                  </p>
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs text-muted-foreground">Total Interest Earned</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-success">
                    +${formatMoney2(compoundResult.totalInterest)}
                  </p>
                </div>
              </div>

              <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <h2 className="text-sm font-semibold">Year-by-Year Growth Breakdown</h2>
                <div className="max-h-96 overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 border-b bg-muted text-right text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Year</th>
                        <th className="px-3 py-2 font-medium">Total Contributed</th>
                        <th className="px-3 py-2 font-medium">Interest Earned</th>
                        <th className="px-3 py-2 font-medium">Ending Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-mono text-xs tabular-nums">
                      {compoundResult.yearlySchedule.map((row) => (
                        <tr key={row.year}>
                          <td className="px-3 py-1.5 text-left text-muted-foreground">
                            Year {row.year}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            ${formatMoney2(row.totalContributed)}
                          </td>
                          <td className="px-3 py-1.5 text-right text-success">
                            +${formatMoney2(row.totalInterest)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold">
                            ${formatMoney2(row.endingBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
