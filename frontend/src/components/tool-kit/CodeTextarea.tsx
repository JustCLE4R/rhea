import { AlertCircle, Download, Eraser } from 'lucide-react';
import { useId, useMemo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { downloadText } from '@/lib/download';
import { formatBytes, formatNumber, getTextStats } from '@/lib/format';
import { cn } from '@/lib/utils';
import { CopyButton } from './CopyButton';

export interface CodeTextareaProps {
  label: string;
  value: string;
  /** Omit to render a read-only output block. */
  onChange?: (value: string) => void;
  placeholder?: string;
  /** Error message shown below the field; also marks the field invalid. */
  error?: string | null;
  /** When set, shows a Download button that saves the value under this file name. */
  downloadFileName?: string;
  downloadMimeType?: string;
  /** Show a copy button. Defaults to `true` for read-only blocks. */
  copyable?: boolean;
  /** Extra toolbar controls rendered before the built-in actions. */
  actions?: ReactNode;
  /** Minimum height utility class for the textarea, e.g. `min-h-80`. */
  minHeightClassName?: string;
  className?: string;
  id?: string;
}

export function CodeTextarea({
  label,
  value,
  onChange,
  placeholder,
  error,
  downloadFileName,
  downloadMimeType = 'text/plain',
  copyable,
  actions,
  minHeightClassName = 'min-h-72',
  className,
  id,
}: CodeTextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const readOnly = onChange === undefined;
  const showCopy = copyable ?? readOnly;
  const stats = useMemo(() => getTextStats(value), [value]);

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <Label htmlFor={fieldId} className="text-sm font-medium">
            {label}
          </Label>
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {formatNumber(stats.chars)} chars · {formatNumber(stats.lines)} lines ·{' '}
            {formatBytes(stats.bytes)}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {actions}
          {!readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange('')}
              disabled={value.length === 0}
            >
              <Eraser aria-hidden />
              Clear
            </Button>
          )}
          {downloadFileName && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => downloadText(value, downloadFileName, downloadMimeType)}
              disabled={value.length === 0}
            >
              <Download aria-hidden />
              Download
            </Button>
          )}
          {showCopy && <CopyButton value={value} label="Copy" variant="ghost" />}
        </div>
      </div>

      <Textarea
        id={fieldId}
        value={value}
        onChange={readOnly ? undefined : (event) => onChange(event.target.value)}
        readOnly={readOnly}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={cn(
          'field-sizing-fixed resize-y font-mono text-[13px] leading-relaxed md:text-[13px]',
          readOnly && 'bg-muted/40 dark:bg-muted/30',
          minHeightClassName,
        )}
      />

      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="font-mono text-[13px] break-words">{error}</span>
        </p>
      )}
    </div>
  );
}
