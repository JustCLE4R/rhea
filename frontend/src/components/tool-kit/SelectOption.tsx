import { useId } from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface SelectOptionItem<T extends string> {
  value: T;
  label: string;
}

export interface SelectOptionProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOptionItem<T>[];
  onValueChange: (value: T) => void;
  disabled?: boolean;
  /** Tailwind width class for the trigger, e.g. `w-36`. */
  triggerClassName?: string;
  className?: string;
}

/** A labelled, type-safe select for enumerated tool options. Unknown values are ignored. */
export function SelectOption<T extends string>({
  label,
  value,
  options,
  onValueChange,
  disabled,
  triggerClassName = 'w-36',
  className,
}: SelectOptionProps<T>) {
  const id = useId();
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Label htmlFor={id} className="text-sm text-muted-foreground">
        {label}
      </Label>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const match = options.find((option) => option.value === next);
          if (match) onValueChange(match.value);
        }}
      >
        <SelectTrigger id={id} size="sm" className={triggerClassName}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
