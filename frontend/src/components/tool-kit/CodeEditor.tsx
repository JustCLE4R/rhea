import { AlertCircle, Download, Eraser } from 'lucide-react';
import { Suspense, lazy, useId, useMemo, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { downloadText } from '@/lib/download';
import { formatBytes, formatNumber, getTextStats } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  LANGUAGE_LABELS,
  detectLanguageFromFilename,
  type CodeLanguage,
  type SqlEditorDialect,
} from './code-languages';
import { CopyButton } from './CopyButton';

export { LANGUAGE_LABELS, detectLanguageFromFilename };
export type { CodeLanguage, SqlEditorDialect };

const CodeEditorInner = lazy(() => import('./CodeEditorInner'));

export interface CodeEditorProps {
  label: string;
  value: string;
  /** Omit to render a read-only syntax-highlighted block. */
  onChange?: (value: string) => void;
  language: CodeLanguage;
  /** Optional SQL dialect when `language === 'sql'`. Defaults to `'postgresql'`. */
  sqlDialect?: SqlEditorDialect;
  /** Explicit read-only override. Defaults to `onChange === undefined`. */
  readOnly?: boolean;
  placeholder?: string;
  /** CSS min-height value (e.g. `'22rem'`). When omitted, `minHeightClassName` is used. */
  minHeight?: string;
  /** CSS max-height value (e.g. `'36rem'`) for bounded scrollable panels. */
  maxHeight?: string;
  /** Responsive Tailwind min-height utility classes, e.g. `'min-h-[22rem] lg:min-h-[32rem]'`. */
  minHeightClassName?: string;
  /** Show gutter line numbers. Defaults to `true`. */
  lineNumbers?: boolean;
  /** Soft-wrap long lines. Defaults to `true`. */
  wordWrap?: boolean;
  /** Error message shown below the editor; also marks the editor invalid. */
  error?: string | null;
  /** 1-based line number highlighted softly in red when a parser reports an error location. */
  errorLine?: number;
  /** When set, shows a Download button that saves the value under this file name. */
  downloadFileName?: string;
  downloadMimeType?: string;
  /** Show a copy button. Defaults to `true` for read-only blocks. */
  copyable?: boolean;
  /** Extra toolbar controls rendered before the built-in actions. */
  actions?: ReactNode;
  className?: string;
  id?: string;
}

export function CodeEditor({
  label,
  value,
  onChange,
  language,
  sqlDialect,
  readOnly: readOnlyProp,
  placeholder,
  minHeight,
  maxHeight,
  minHeightClassName = 'min-h-72',
  lineNumbers = true,
  wordWrap = true,
  error,
  errorLine,
  downloadFileName,
  downloadMimeType = 'text/plain',
  copyable,
  actions,
  className,
  id,
}: CodeEditorProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const isReadOnly = readOnlyProp ?? onChange === undefined;
  const showCopy = copyable ?? isReadOnly;
  const stats = useMemo(() => getTextStats(value), [value]);

  function focusEditor() {
    const el = document.getElementById(fieldId);
    el?.focus();
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Label
            htmlFor={fieldId}
            onClick={focusEditor}
            className="cursor-pointer text-sm font-medium"
          >
            {label}
          </Label>
          <Badge variant="secondary" className="px-1.5 py-0 font-mono text-[10px] uppercase">
            {LANGUAGE_LABELS[language]}
          </Badge>
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {formatNumber(stats.chars)} chars · {formatNumber(stats.lines)} lines ·{' '}
            {formatBytes(stats.bytes)}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {actions}
          {!isReadOnly && onChange && (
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

      <Suspense
        fallback={
          <div
            aria-busy="true"
            style={{ minHeight, maxHeight }}
            className={cn(
              'rounded-md border bg-muted/20 animate-pulse',
              isReadOnly && 'bg-muted/40 dark:bg-muted/30',
              !minHeight && minHeightClassName,
            )}
          />
        }
      >
        <CodeEditorInner
          id={fieldId}
          label={label}
          value={value}
          onChange={isReadOnly ? undefined : onChange}
          language={language}
          sqlDialect={sqlDialect}
          readOnly={isReadOnly}
          placeholder={placeholder}
          minHeight={minHeight}
          maxHeight={maxHeight}
          minHeightClassName={minHeightClassName}
          lineNumbers={lineNumbers}
          wordWrap={wordWrap}
          hasError={Boolean(error)}
          errorId={error ? errorId : undefined}
          errorLine={error ? errorLine : undefined}
        />
      </Suspense>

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
