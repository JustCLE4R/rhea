import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  DEFAULT_DISCOUNT_TAX_INPUTS,
  calculateDiscountAndTax,
  formatCurrencyAmount,
  type DiscountKind,
  type DiscountTaxInputs,
  type TaxPricingMode,
} from './logic';
import { toolMeta } from './meta';

const KIND_OPTIONS: readonly { value: DiscountKind; label: string }[] = [
  { value: 'percent', label: 'Percent (%)' },
  { value: 'fixed', label: 'Fixed ($)' },
];

const TAX_MODE_OPTIONS: readonly { value: TaxPricingMode; label: string }[] = [
  { value: 'exclusive', label: 'Tax-exclusive (added at checkout)' },
  { value: 'inclusive', label: 'Tax-inclusive (VAT / GST included)' },
];

export default function DiscountTaxCalculatorTool() {
  const id = useId();
  const [inputs, setInputs] = useState<DiscountTaxInputs>(DEFAULT_DISCOUNT_TAX_INPUTS);

  const result = useMemo(() => calculateDiscountAndTax(inputs), [inputs]);

  function update<K extends keyof DiscountTaxInputs>(key: K, val: DiscountTaxInputs[K]) {
    setInputs((prev) => ({ ...prev, [key]: val }));
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={() => setInputs(DEFAULT_DISCOUNT_TAX_INPUTS)}>
      <SplitPane className="items-start">
        {/* Left Card: Inputs */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Pricing, Stacked Discounts & Tax</h2>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-orig`}>Original price</Label>
            <Input
              id={`${id}-orig`}
              type="number"
              min={0}
              step="any"
              value={inputs.originalPrice}
              onChange={(e) => update('originalPrice', Number(e.target.value || 0))}
              className="font-mono"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-d1`}>Primary discount</Label>
              <Input
                id={`${id}-d1`}
                type="number"
                min={0}
                step="any"
                value={inputs.primaryDiscountValue}
                onChange={(e) => update('primaryDiscountValue', Number(e.target.value || 0))}
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-d1-kind`}>Primary discount type</Label>
              <Select
                value={inputs.primaryDiscountKind}
                onValueChange={(v) => {
                  if (v === 'percent' || v === 'fixed') update('primaryDiscountKind', v);
                }}
              >
                <SelectTrigger id={`${id}-d1-kind`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-d2`}>Extra stacked coupon / discount</Label>
              <Input
                id={`${id}-d2`}
                type="number"
                min={0}
                step="any"
                value={inputs.secondaryDiscountValue}
                onChange={(e) => update('secondaryDiscountValue', Number(e.target.value || 0))}
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-d2-kind`}>Extra discount type</Label>
              <Select
                value={inputs.secondaryDiscountKind}
                onValueChange={(v) => {
                  if (v === 'percent' || v === 'fixed') update('secondaryDiscountKind', v);
                }}
              >
                <SelectTrigger id={`${id}-d2-kind`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-tax`}>Sales tax / VAT (%)</Label>
              <Input
                id={`${id}-tax`}
                type="number"
                min={0}
                max={100}
                step="any"
                value={inputs.taxPercent}
                onChange={(e) => update('taxPercent', Number(e.target.value || 0))}
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-tax-mode`}>Tax pricing mode</Label>
              <Select
                value={inputs.taxMode}
                onValueChange={(v) => {
                  if (v === 'exclusive' || v === 'inclusive') update('taxMode', v);
                }}
              >
                <SelectTrigger id={`${id}-tax-mode`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TAX_MODE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {result.error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {result.error}
            </div>
          )}
        </section>

        {/* Right Card: Receipt Breakdown */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Receipt Breakdown</h2>

          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Original price</dt>
              <dd className="shrink-0 text-right font-mono tabular-nums">
                ${formatCurrencyAmount(result.originalPrice)}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Total savings</dt>
              <dd className="shrink-0 text-right font-mono text-success tabular-nums">
                −${formatCurrencyAmount(result.totalSavings)} ({result.effectiveDiscountPercent}%
                off)
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Discounted subtotal (pre-tax)</dt>
              <dd className="shrink-0 text-right font-mono tabular-nums">
                ${formatCurrencyAmount(result.netBeforeTax)}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">
                Tax ({inputs.taxPercent}% {inputs.taxMode})
              </dt>
              <dd className="shrink-0 text-right font-mono tabular-nums">
                ${formatCurrencyAmount(result.taxAmount)}
              </dd>
            </div>

            <Separator className="my-1" />

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div>
                <dt className="text-xs text-muted-foreground">Final Price</dt>
                <dd className="mt-0.5 font-mono text-2xl font-bold text-primary tabular-nums">
                  ${formatCurrencyAmount(result.finalPrice)}
                </dd>
              </div>
              <CopyButton value={formatCurrencyAmount(result.finalPrice)} label="Copy" />
            </div>
          </dl>
        </section>
      </SplitPane>
    </ToolPageShell>
  );
}
