import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { FieldValue, FormFieldInfo } from './logic';

export interface FieldInputProps {
  field: FormFieldInfo;
  value: FieldValue;
  error: string | null;
  onChange: (value: FieldValue) => void;
}

const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50';

/** One editable AcroForm field. Native controls keep keyboard and screen-reader behaviour simple. */
export function FieldInput({ field, value, error, onChange }: FieldInputProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const disabled = field.readOnly || field.kind === 'button' || field.kind === 'signature' || field.kind === 'unknown';
  const label = (
    <span className="flex items-center gap-1">
      <span className="font-mono text-xs break-all">{field.name}</span>
      {field.required && (
        <span className="text-destructive" aria-label="required">
          *
        </span>
      )}
      {field.readOnly && <span className="text-xs text-muted-foreground">(read-only)</span>}
    </span>
  );
  const common = { 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? errorId : undefined };

  let control: React.ReactNode;
  if (field.kind === 'checkbox') {
    control = (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" id={id} checked={value === true} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-primary" {...common} />
        Checked
      </label>
    );
  } else if (field.kind === 'dropdown' || field.kind === 'radio') {
    control = (
      <select id={id} value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={selectClass} {...common}>
        <option value="">— none —</option>
        {field.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  } else if (field.kind === 'optionList') {
    const selected = Array.isArray(value) ? value : [];
    control = (
      <select
        id={id}
        multiple={field.multiSelect}
        value={field.multiSelect ? selected : (selected[0] ?? '')}
        disabled={disabled}
        onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value).filter(Boolean))}
        className={cn(selectClass, field.multiSelect && 'h-auto min-h-20 py-1')}
        {...common}
      >
        {!field.multiSelect && <option value="">— none —</option>}
        {field.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  } else if (field.kind === 'text') {
    const text = typeof value === 'string' ? value : '';
    control = field.multiline ? (
      <Textarea id={id} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)} rows={3} {...common} />
    ) : (
      <Input id={id} value={text} disabled={disabled} maxLength={field.maxLength ?? undefined} onChange={(e) => onChange(e.target.value)} {...common} />
    );
  } else {
    control = <p className="text-xs text-muted-foreground">{field.kind === 'signature' ? 'Signature field (use the PDF Signature tool to add a visual signature).' : 'Not editable here.'}</p>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {field.kind === 'checkbox' ? <span className="text-sm">{label}</span> : <Label htmlFor={id}>{label}</Label>}
      {control}
      {field.kind === 'text' && field.maxLength !== null && typeof value === 'string' && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {[...value].length}/{field.maxLength}
        </span>
      )}
      {error && (
        <span id={errorId} role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
