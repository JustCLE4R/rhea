import { ArrowLeftRight } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  UNIT_CATEGORIES,
  convertUnitValue,
  type UnitCategoryId,
  type UnitCategorySpec,
} from './logic';
import { toolMeta } from './meta';

export default function UnitConverterTool() {
  const valId = useId();
  const initialSpec = UNIT_CATEGORIES[0] as UnitCategorySpec;

  const [categoryId, setCategoryId] = useState<UnitCategoryId>(initialSpec.id);
  const [fromUnit, setFromUnit] = useState<string>(initialSpec.defaultFrom);
  const [toUnit, setToUnit] = useState<string>(initialSpec.defaultTo);
  const [valueInput, setValueInput] = useState('1');

  const category = useMemo(
    () => UNIT_CATEGORIES.find((c) => c.id === categoryId) ?? initialSpec,
    [categoryId, initialSpec],
  );

  const unitOptions = useMemo(
    () => category.units.map((u) => ({ value: u.id, label: `${u.label} (${u.symbol})` })),
    [category],
  );

  const primary = useMemo(
    () => convertUnitValue(valueInput, categoryId, fromUnit, toUnit),
    [valueInput, categoryId, fromUnit, toUnit],
  );

  const allTable = useMemo(() => {
    if (!valueInput.trim() || primary.error) return [];
    return category.units.map((u) => ({
      unit: u,
      converted: convertUnitValue(valueInput, categoryId, fromUnit, u.id).formatted,
    }));
  }, [valueInput, categoryId, fromUnit, category, primary.error]);

  function handleSelectCategory(nextCatId: UnitCategoryId) {
    const nextCat = UNIT_CATEGORIES.find((c) => c.id === nextCatId);
    if (!nextCat) return;
    setCategoryId(nextCatId);
    setFromUnit(nextCat.defaultFrom);
    setToUnit(nextCat.defaultTo);
  }

  function handleSwap() {
    setFromUnit(toUnit);
    setToUnit(fromUnit);
  }

  function handleReset() {
    setCategoryId(initialSpec.id);
    setFromUnit(initialSpec.defaultFrom);
    setToUnit(initialSpec.defaultTo);
    setValueInput('1');
  }

  const targetUnitMeta = category.units.find((u) => u.id === toUnit);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        {/* Category Pills */}
        <div
          role="group"
          aria-label="Unit category"
          className="flex flex-wrap gap-1.5 rounded-lg border bg-card p-3"
        >
          {UNIT_CATEGORIES.map((cat) => (
            <Button
              key={cat.id}
              type="button"
              size="sm"
              variant={categoryId === cat.id ? 'default' : 'outline'}
              aria-pressed={categoryId === cat.id}
              onClick={() => handleSelectCategory(cat.id)}
            >
              {cat.name}
            </Button>
          ))}
        </div>

        {/* Main Converter Card */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <div className="grid items-end gap-4 md:grid-cols-12">
            <div className="flex flex-col gap-1.5 md:col-span-3">
              <Label htmlFor={valId}>Value</Label>
              <Input
                id={valId}
                value={valueInput}
                onChange={(e) => setValueInput(e.target.value)}
                aria-invalid={Boolean(primary.error)}
                placeholder="1"
                className="font-mono"
              />
            </div>

            <div className="md:col-span-4">
              <SelectOption
                label="From"
                value={fromUnit}
                options={unitOptions}
                onValueChange={setFromUnit}
                triggerClassName="w-full"
                className="flex-col items-stretch gap-1.5"
              />
            </div>

            <div className="flex justify-center md:col-span-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleSwap}
                aria-label="Swap source and target units"
                title="Swap units"
              >
                <ArrowLeftRight aria-hidden />
              </Button>
            </div>

            <div className="md:col-span-4">
              <SelectOption
                label="To"
                value={toUnit}
                options={unitOptions}
                onValueChange={setToUnit}
                triggerClassName="w-full"
                className="flex-col items-stretch gap-1.5"
              />
            </div>
          </div>

          {primary.error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {primary.error}
            </div>
          )}

          {primary.formatted && !primary.error && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/30 px-4 py-3"
            >
              <div>
                <p className="text-xs text-muted-foreground">Converted Result</p>
                <p className="mt-0.5 font-mono text-xl font-semibold">
                  {primary.formatted}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    {targetUnitMeta?.symbol}
                  </span>
                </p>
              </div>
              <CopyButton value={primary.formatted} label="Copy value" />
            </div>
          )}
        </section>

        {/* All Equivalents in Category */}
        {allTable.length > 0 && (
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">All {category.name} Equivalents</h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {allTable.map(({ unit, converted }) => (
                <div
                  key={unit.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs text-muted-foreground">{unit.label}</p>
                    <p className="truncate font-mono text-sm font-medium">
                      {converted} <span className="text-muted-foreground">{unit.symbol}</span>
                    </p>
                  </div>
                  <CopyButton value={converted} variant="ghost" />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </ToolPageShell>
  );
}
