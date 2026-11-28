import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

const COPIED_RESET_MS = 1500;

export interface CopyButtonProps
  extends Omit<ComponentProps<typeof Button>, 'value' | 'onClick' | 'children'> {
  /** Text written to the clipboard. */
  value: string;
  /** Visible label. When omitted the button is icon-only (with an accessible label). */
  label?: string;
  successMessage?: string;
}

export function CopyButton({
  value,
  label,
  successMessage = 'Copied to clipboard',
  disabled,
  variant = 'outline',
  size,
  ...props
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(successMessage);
      clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    } catch {
      toast.error('Could not access the clipboard. Copy the text manually.');
    }
  }

  const Icon = copied ? Check : Copy;
  const accessibleLabel = label ?? (copied ? 'Copied' : 'Copy to clipboard');

  return (
    <Button
      type="button"
      variant={variant}
      size={size ?? (label ? 'sm' : 'icon-sm')}
      disabled={disabled || value.length === 0}
      onClick={() => void handleCopy()}
      aria-label={label ? undefined : accessibleLabel}
      title={label ? undefined : accessibleLabel}
      {...props}
    >
      <Icon className={copied ? 'text-success' : undefined} aria-hidden />
      {label && <span>{copied ? 'Copied' : label}</span>}
    </Button>
  );
}
