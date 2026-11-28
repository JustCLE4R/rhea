import { useId } from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

export interface ToggleOptionProps {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Optional hint shown as a tooltip (title) on the label. */
  hint?: string;
  className?: string;
}

/** A labelled switch for boolean tool options. */
export function ToggleOption({ label, checked, onCheckedChange, disabled, hint, className }: ToggleOptionProps) {
  const id = useId();
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
      <Label htmlFor={id} title={hint} className={cn(disabled && 'opacity-50')}>
        {label}
      </Label>
    </div>
  );
}
