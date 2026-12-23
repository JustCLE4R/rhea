// Photo Collage: the small form pieces its panels share. Text to Image has its own, similar ones; they are
// not shared on purpose (a second tool is not yet a reason to move them into the tool-kit, D73), but the
// numbers here keep what the user typed while the field has focus, because a photo's size has a wide range
// and a clamped value must not rewrite a half-typed number ("1" must not become "16" before "1000" is typed).
import { useId, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';

/** A checkerboard behind transparent areas, for the preview and the thumbnails only; it is never drawn into an export. */
export const CHECKER =
  'bg-[length:16px_16px] bg-[linear-gradient(45deg,#d4d4d8_25%,transparent_25%,transparent_75%,#d4d4d8_75%),linear-gradient(45deg,#d4d4d8_25%,#fff_25%,#fff_75%,#d4d4d8_75%)] [background-position:0_0,8px_8px]';

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const solid = value.length === 4 ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}` : value.slice(0, 7);
  const alpha = value.length === 9 ? value.slice(7) : '';
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <input
        id={id}
        type="color"
        value={solid}
        onChange={(event) => onChange(`${event.target.value}${alpha}`)}
        className="h-8 w-14 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
      />
    </div>
  );
}

/** A value for display: at most two decimals, no trailing zeros. */
function shown(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toFixed(2))) : '';
}

interface NumberInputProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  className?: string;
  'aria-label'?: string;
  disabled?: boolean;
}

/** A number box that applies every valid number as it is typed, and shows what was typed until it loses focus. */
export function NumberInput({ id, value, min, max, step = 1, onChange, className, 'aria-label': ariaLabel, disabled }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      value={draft ?? shown(value)}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = event.target.valueAsNumber;
        if (Number.isFinite(next)) onChange(next);
      }}
      onBlur={() => setDraft(null)}
      className={className}
    />
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}

/** A slider with a number box beside it; both change the same value. */
export function NumberField({ label, value, min, max, step = 1, unit, onChange }: NumberFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id} className="text-sm">
          {label}
        </Label>
        <div className="flex items-center gap-1">
          <NumberInput id={id} value={value} min={min} max={max} step={step} onChange={onChange} className="h-8 w-20 text-right" />
          {unit && <span className="w-5 text-xs text-muted-foreground">{unit}</span>}
        </div>
      </div>
      <Slider
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={[Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))]}
        onValueChange={(next) => {
          const first = next[0];
          if (first !== undefined) onChange(first);
        }}
      />
    </div>
  );
}

/** A label above a number box (no slider): for exact sizes and positions. */
export function LabeledNumber({ label, value, min, max, step = 1, unit, onChange, disabled }: NumberFieldProps & { disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className="text-sm">
        {label}
        {unit ? <span className="text-muted-foreground"> ({unit})</span> : null}
      </Label>
      <NumberInput id={id} value={value} min={min} max={max} step={step} onChange={onChange} disabled={disabled} className="h-8" />
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}
