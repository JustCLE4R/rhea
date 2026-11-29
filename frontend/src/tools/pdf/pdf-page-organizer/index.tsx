import {
  ArrowDown,
  ArrowUp,
  Download,
  Loader2,
  RotateCw,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  MAX_PDF_FILE_BYTES,
  exportOrganizedPdf,
  inspectPdfPages,
  movePageItem,
  normalizeRotation,
  rotateAllActivePages,
  rotatePageItem,
  toggleDeletePageItem,
  type OrganizedPageItem,
} from './logic';
import { toolMeta } from './meta';

interface SourceDoc {
  name: string;
  size: number;
  bytes: Uint8Array;
  initialPages: OrganizedPageItem[];
}

export default function PdfPageOrganizerTool() {
  const [source, setSource] = useState<SourceDoc | null>(null);
  const [pages, setPages] = useState<OrganizedPageItem[]>([]);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const counts = useMemo(() => {
    const kept = pages.filter((p) => !p.deleted).length;
    const deleted = pages.length - kept;
    const rotated = pages.filter((p) => !p.deleted && p.addedRotation !== 0).length;
    return { kept, deleted, rotated };
  }, [pages]);

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);
    setStatusMsg(null);
    setIsLoadingFile(true);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const inspected = await inspectPdfPages(bytes);
      if (inspected.error) {
        setSource(null);
        setPages([]);
        setError(`${file.name}: ${inspected.error}`);
      } else {
        setSource({
          name: file.name,
          size: file.size,
          bytes,
          initialPages: inspected.pages,
        });
        setPages(inspected.pages);
      }
    } catch {
      setError(`${file.name}: Failed to read PDF file.`);
    } finally {
      setIsLoadingFile(false);
    }
  }

  function handleRotate(id: string, delta: 90 | 180 | 270) {
    setError(null);
    setStatusMsg(null);
    setPages((prev) => rotatePageItem(prev, id, delta));
  }

  function handleRotateAll(delta: 90 | 180 | 270) {
    setError(null);
    setStatusMsg(null);
    setPages((prev) => rotateAllActivePages(prev, delta));
  }

  function handleMove(from: number, to: number) {
    setError(null);
    setStatusMsg(null);
    setPages((prev) => movePageItem(prev, from, to));
  }

  function handleToggleDelete(id: string) {
    setStatusMsg(null);
    const next = toggleDeletePageItem(pages, id);
    setPages(next.pages);
    setError(next.error);
  }

  function handleRestorePageEdits() {
    if (!source) return;
    setError(null);
    setStatusMsg(null);
    setPages(source.initialPages);
  }

  async function handleExport() {
    if (!source) return;
    setError(null);
    setStatusMsg(null);
    setIsExporting(true);

    const result = await exportOrganizedPdf(source.bytes, pages);
    setIsExporting(false);

    if (result.error || !result.pdfBytes) {
      setError(result.error ?? 'Failed to export organized PDF.');
      return;
    }

    const base = source.name.replace(/\.pdf$/i, '') || 'document';
    const outName = `${base}-organized.pdf`;
    const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, outName);
    setStatusMsg(
      `Exported ${formatNumber(result.exportedPageCount)} ${result.exportedPageCount === 1 ? 'page' : 'pages'} (${formatBytes(blob.size)}) as ${outName}.`,
    );
  }

  function handleReset() {
    setSource(null);
    setPages([]);
    setError(null);
    setStatusMsg(null);
  }

  // Precompute 1-based output position for kept pages
  const outputNumbers = useMemo(() => {
    const map = new Map<string, number>();
    let n = 1;
    for (const p of pages) {
      if (!p.deleted) {
        map.set(p.id, n++);
      }
    }
    return map;
  }, [pages]);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser — files never leave your device. Recommended under
            ~25–50 MB for smooth browser performance.
          </span>
        </div>

        {!source ? (
          <FileDropzone
            accept="application/pdf,.pdf"
            maxSizeBytes={MAX_PDF_FILE_BYTES}
            disabled={isLoadingFile}
            onFilesSelected={(selected) => void handleFileSelected(selected)}
            onFilesRejected={(rejections) =>
              setError(rejections.map((r) => r.message).join(' · '))
            }
            label="Drop a PDF file here or click to browse"
            hint="Single PDF document"
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold">{source.name}</p>
              <Badge variant="secondary">
                {formatNumber(counts.kept)} kept · {formatNumber(counts.deleted)} deleted ·{' '}
                {formatBytes(source.size)}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExporting}
                onClick={handleRestorePageEdits}
              >
                <Undo2 aria-hidden />
                Undo edits
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExporting}
                onClick={handleReset}
              >
                <Trash2 aria-hidden />
                Remove PDF
              </Button>
            </div>
          </div>
        )}

        {isLoadingFile && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Inspecting PDF pages…</span>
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

        {source && pages.length > 0 && (
          <>
            <OptionsBar className="justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">Bulk rotate kept:</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isExporting}
                  onClick={() => handleRotateAll(90)}
                >
                  <RotateCw aria-hidden />
                  +90°
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isExporting}
                  onClick={() => handleRotateAll(180)}
                >
                  <RotateCw aria-hidden />
                  +180°
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isExporting}
                  onClick={() => handleRotateAll(270)}
                >
                  <RotateCw aria-hidden />
                  +270°
                </Button>
              </div>

              <Button
                type="button"
                disabled={isExporting || counts.kept === 0}
                onClick={() => void handleExport()}
              >
                {isExporting ? (
                  <>
                    <Loader2 className="animate-spin" aria-hidden />
                    Exporting PDF…
                  </>
                ) : (
                  <>
                    <Download aria-hidden />
                    Export organized PDF ({formatNumber(counts.kept)}{' '}
                    {counts.kept === 1 ? 'page' : 'pages'})
                  </>
                )}
              </Button>
            </OptionsBar>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pages.map((item, idx) => {
                const effectiveAngle = normalizeRotation(
                  item.originalRotation + item.addedRotation,
                );
                const outPos = outputNumbers.get(item.id);

                return (
                  <div
                    key={item.id}
                    className={cn(
                      'flex flex-col gap-3 rounded-lg border bg-card p-4 transition-opacity',
                      item.deleted && 'border-dashed opacity-60',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={item.deleted ? 'outline' : 'secondary'} className="font-mono">
                          {item.deleted ? 'Deleted' : `#${outPos}`}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          Orig p.{item.originalPageNumber}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={idx === 0 || isExporting}
                          onClick={() => handleMove(idx, idx - 1)}
                          aria-label={`Move original page ${item.originalPageNumber} earlier`}
                          title="Move earlier"
                        >
                          <ArrowUp aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={idx === pages.length - 1 || isExporting}
                          onClick={() => handleMove(idx, idx + 1)}
                          aria-label={`Move original page ${item.originalPageNumber} later`}
                          title="Move later"
                        >
                          <ArrowDown aria-hidden />
                        </Button>
                      </div>
                    </div>

                    {/* Visual page orientation indicator */}
                    <div className="flex h-28 items-center justify-center rounded-md border bg-muted/30">
                      <div
                        style={{ transform: `rotate(${effectiveAngle}deg)` }}
                        className="flex h-20 w-14 flex-col items-center justify-between rounded border bg-background p-1.5 text-[10px] font-mono shadow-xs transition-transform"
                      >
                        <span className="font-semibold text-primary">TOP</span>
                        <span className="text-muted-foreground">p.{item.originalPageNumber}</span>
                        <span>{effectiveAngle}°</span>
                      </div>
                    </div>

                    <p className="text-center text-xs text-muted-foreground">
                      {item.widthPt} × {item.heightPt} pt
                      {item.addedRotation !== 0 ? ` · Rotated +${item.addedRotation}°` : ''}
                    </p>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t pt-3">
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={item.deleted || isExporting}
                          onClick={() => handleRotate(item.id, 90)}
                          aria-label={`Rotate page ${item.originalPageNumber} by 90 degrees`}
                        >
                          90°
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={item.deleted || isExporting}
                          onClick={() => handleRotate(item.id, 180)}
                          aria-label={`Rotate page ${item.originalPageNumber} by 180 degrees`}
                        >
                          180°
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={item.deleted || isExporting}
                          onClick={() => handleRotate(item.id, 270)}
                          aria-label={`Rotate page ${item.originalPageNumber} by 270 degrees`}
                        >
                          270°
                        </Button>
                      </div>

                      <Button
                        type="button"
                        variant={item.deleted ? 'secondary' : 'ghost'}
                        size="xs"
                        aria-pressed={item.deleted}
                        disabled={isExporting}
                        onClick={() => handleToggleDelete(item.id)}
                      >
                        {item.deleted ? (
                          <>
                            <Undo2 aria-hidden />
                            Restore
                          </>
                        ) : (
                          <>
                            <Trash2 aria-hidden />
                            Delete
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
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
