import {
  ArrowDown,
  ArrowUp,
  Download,
  GripVertical,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  DEFAULT_MERGED_FILENAME,
  MAX_PDF_FILE_BYTES,
  inspectPdfBytes,
  mergePdfDocuments,
  normalizePdfFileName,
  reorderItems,
} from './logic';
import { toolMeta } from './meta';

interface QueuedPdfFile {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

export default function PdfMergerTool() {
  const filenameId = useId();

  const [files, setFiles] = useState<QueuedPdfFile[]>([]);
  const [outputName, setOutputName] = useState(DEFAULT_MERGED_FILENAME);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const summary = useMemo(() => {
    let totalBytes = 0;
    let totalPages = 0;
    for (const f of files) {
      totalBytes += f.size;
      totalPages += f.pageCount;
    }
    return { totalBytes, totalPages };
  }, [files]);

  async function handleFilesSelected(selected: File[]) {
    setError(null);
    setStatusMsg(null);
    setIsInspecting(true);

    const added: QueuedPdfFile[] = [];
    const errors: string[] = [];

    for (const file of selected) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const inspected = await inspectPdfBytes(bytes, file.name);
        if (inspected.error) {
          errors.push(inspected.error);
        } else {
          added.push({
            id: crypto.randomUUID(),
            name: file.name,
            size: file.size,
            pageCount: inspected.pageCount,
            bytes,
          });
        }
      } catch {
        errors.push(`${file.name}: Failed to read file bytes.`);
      }
    }

    if (added.length > 0) {
      setFiles((prev) => [...prev, ...added]);
    }
    if (errors.length > 0) {
      setError(errors.join(' '));
    }
    setIsInspecting(false);
  }

  function handleMove(from: number, to: number) {
    setFiles((prev) => reorderItems(prev, from, to));
    setStatusMsg(null);
  }

  function handleRemove(id: string) {
    setFiles((prev) => prev.filter((item) => item.id !== id));
    setStatusMsg(null);
  }

  async function handleMerge() {
    setError(null);
    setStatusMsg(null);
    setIsMerging(true);

    const result = await mergePdfDocuments(
      files.map((f) => ({ name: f.name, bytes: f.bytes })),
    );
    setIsMerging(false);

    if (result.error || !result.pdfBytes) {
      setError(result.error ?? 'Unable to merge PDF documents.');
      return;
    }

    const fileName = normalizePdfFileName(outputName);
    const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, fileName);
    setStatusMsg(
      `Merged ${formatNumber(files.length)} files (${formatNumber(result.totalPages)} pages, ${formatBytes(blob.size)}) into ${fileName}.`,
    );
  }

  function handleReset() {
    setFiles([]);
    setOutputName(DEFAULT_MERGED_FILENAME);
    setDragIndex(null);
    setDragOverIndex(null);
    setError(null);
    setStatusMsg(null);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser — files never leave your device. Recommended under
            ~25–50 MB total for smooth performance.
          </span>
        </div>

        <FileDropzone
          accept="application/pdf,.pdf"
          multiple
          maxSizeBytes={MAX_PDF_FILE_BYTES}
          disabled={isInspecting || isMerging}
          onFilesSelected={(selected) => void handleFilesSelected(selected)}
          onFilesRejected={(rejections) =>
            setError(rejections.map((r) => r.message).join(' · '))
          }
          label="Drop PDF files here or click to browse"
          hint="Select two or more PDF documents"
        />

        {isInspecting && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Inspecting PDF headers and page counts…</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">Merge Queue</h2>
                <Badge variant="secondary">
                  {formatNumber(files.length)} {files.length === 1 ? 'file' : 'files'} ·{' '}
                  {formatNumber(summary.totalPages)}{' '}
                  {summary.totalPages === 1 ? 'page' : 'pages'} ·{' '}
                  {formatBytes(summary.totalBytes)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Drag rows or use arrow buttons to set merge order
              </p>
            </div>

            <ul className="flex flex-col gap-2" aria-label="PDF files to merge">
              {files.map((item, idx) => (
                <li
                  key={item.id}
                  draggable={!isMerging}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIndex(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null && dragIndex !== idx) {
                      handleMove(dragIndex, idx);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-md border bg-background px-3 py-2.5 transition-colors',
                    dragOverIndex === idx && dragIndex !== idx && 'border-ring bg-accent/40',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <GripVertical
                      className="size-4 shrink-0 cursor-grab text-muted-foreground"
                      aria-hidden
                    />
                    <Badge variant="outline" className="font-mono text-xs">
                      #{idx + 1}
                    </Badge>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatNumber(item.pageCount)}{' '}
                        {item.pageCount === 1 ? 'page' : 'pages'} · {formatBytes(item.size)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={idx === 0 || isMerging}
                      onClick={() => handleMove(idx, idx - 1)}
                      aria-label={`Move ${item.name} up`}
                      title="Move up"
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={idx === files.length - 1 || isMerging}
                      onClick={() => handleMove(idx, idx + 1)}
                      aria-label={`Move ${item.name} down`}
                      title="Move down"
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={isMerging}
                      onClick={() => handleRemove(item.id)}
                      aria-label={`Remove ${item.name}`}
                      title="Remove file"
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4">
              <div className="flex min-w-[14rem] flex-col gap-1.5">
                <Label htmlFor={filenameId}>Output file name</Label>
                <Input
                  id={filenameId}
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder={DEFAULT_MERGED_FILENAME}
                />
              </div>

              <Button
                type="button"
                disabled={files.length < 2 || isMerging || isInspecting}
                onClick={() => void handleMerge()}
              >
                {isMerging ? (
                  <>
                    <Loader2 className="animate-spin" aria-hidden />
                    Merging PDFs…
                  </>
                ) : (
                  <>
                    <Download aria-hidden />
                    Merge & download PDF
                  </>
                )}
              </Button>
            </div>

            {files.length === 1 && (
              <p className="text-xs text-muted-foreground">
                Add at least one more PDF document to enable merging.
              </p>
            )}
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
          >
            {statusMsg}
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
