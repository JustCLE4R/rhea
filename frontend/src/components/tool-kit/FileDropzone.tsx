import { Upload } from 'lucide-react';
import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface FileDropzoneProps {
  /** Same syntax as `<input accept>`: MIME types (`image/*`, `application/pdf`) or extensions (`.png`). */
  accept?: string;
  multiple?: boolean;
  maxSizeBytes?: number;
  disabled?: boolean;
  onFilesSelected: (files: File[]) => void;
  /** Called with files that failed validation. Defaults to a toast per rejection. */
  onFilesRejected?: (rejections: FileRejection[]) => void;
  label?: string;
  hint?: string;
  className?: string;
}

export interface FileRejection {
  file: File;
  reason: 'type' | 'size';
  message: string;
}

/** Checks a file against an `accept` attribute string. Exported for unit testing. */
export function matchesAccept(file: Pick<File, 'name' | 'type'>, accept?: string): boolean {
  if (!accept) return true;
  const patterns = accept
    .split(',')
    .map((pattern) => pattern.trim().toLowerCase())
    .filter(Boolean);
  if (patterns.length === 0) return true;

  const fileName = file.name.toLowerCase();
  const mimeType = file.type.toLowerCase();

  return patterns.some((pattern) => {
    if (pattern.startsWith('.')) return fileName.endsWith(pattern);
    if (pattern.endsWith('/*')) return mimeType.startsWith(pattern.slice(0, -1));
    return mimeType === pattern;
  });
}

export function FileDropzone({
  accept,
  multiple = false,
  maxSizeBytes,
  disabled = false,
  onFilesSelected,
  onFilesRejected,
  label = 'Drop files here or click to browse',
  hint,
  className,
}: FileDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  function processFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const candidates = multiple ? Array.from(fileList) : Array.from(fileList).slice(0, 1);
    const accepted: File[] = [];
    const rejected: FileRejection[] = [];

    for (const file of candidates) {
      if (!matchesAccept(file, accept)) {
        rejected.push({ file, reason: 'type', message: `${file.name}: unsupported file type` });
      } else if (maxSizeBytes !== undefined && file.size > maxSizeBytes) {
        rejected.push({
          file,
          reason: 'size',
          message: `${file.name}: larger than ${formatBytes(maxSizeBytes)}`,
        });
      } else {
        accepted.push(file);
      }
    }

    if (rejected.length > 0) {
      if (onFilesRejected) onFilesRejected(rejected);
      else rejected.forEach((rejection) => toast.error(rejection.message));
    }
    if (accepted.length > 0) onFilesSelected(accepted);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (!disabled) processFiles(event.dataTransfer.files);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!disabled) setIsDragging(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      inputRef.current?.click();
    }
  }

  const details = [hint, maxSizeBytes !== undefined ? `Max ${formatBytes(maxSizeBytes)}` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-labelledby={`${inputId}-label`}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={disabled ? undefined : handleKeyDown}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center transition-colors outline-none',
        'hover:border-ring hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
        isDragging && 'border-ring bg-accent/60',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-full border bg-background">
        <Upload className="size-4 text-muted-foreground" aria-hidden />
      </div>
      <p id={`${inputId}-label`} className="text-sm font-medium">
        {label}
      </p>
      {details && <p className="text-xs text-muted-foreground">{details}</p>}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          processFiles(event.target.files);
          // Allow selecting the same file again.
          event.target.value = '';
        }}
      />
    </div>
  );
}
