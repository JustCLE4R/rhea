import {
  ArrowDown,
  ArrowUp,
  Download,
  GripVertical,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  DEFAULT_IMAGE_TO_PDF_OPTIONS,
  MAX_IMAGE_FILE_BYTES,
  buildPdfFromImages,
  computeImagePlacement,
  detectImageFormat,
  reorderImages,
  type ImageToPdfOptions,
  type MarginPreset,
  type PageOrientation,
  type PageSizePreset,
} from './logic';
import { toolMeta } from './meta';

const PAGE_SIZE_OPTIONS: readonly { value: PageSizePreset; label: string }[] = [
  { value: 'a4', label: 'A4 (210 × 297 mm)' },
  { value: 'letter', label: 'US Letter (8.5 × 11 in)' },
  { value: 'fit', label: 'Fit to Image' },
];

const ORIENTATION_OPTIONS: readonly { value: PageOrientation; label: string }[] = [
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
];

const MARGIN_OPTIONS: readonly { value: MarginPreset; label: string }[] = [
  { value: 'none', label: 'None (0 pt)' },
  { value: 'small', label: 'Small (18 pt)' },
  { value: 'medium', label: 'Medium (36 pt)' },
  { value: 'large', label: 'Large (54 pt)' },
];

interface QueuedImage {
  id: string;
  name: string;
  size: number;
  bytes: Uint8Array;
  previewUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

export default function ImageToPdfTool() {
  const filenameId = useId();
  const activeUrlsRef = useRef<Set<string>>(new Set());

  const [images, setImages] = useState<QueuedImage[]>([]);
  const [options, setOptions] = useState<ImageToPdfOptions>(DEFAULT_IMAGE_TO_PDF_OPTIONS);
  const [outputName, setOutputName] = useState('images.pdf');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const urls = activeUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  function revokeUrl(url: string) {
    URL.revokeObjectURL(url);
    activeUrlsRef.current.delete(url);
  }

  async function handleFilesSelected(selected: File[]) {
    setError(null);
    setStatusMsg(null);

    const added: QueuedImage[] = [];
    const errors: string[] = [];

    for (const file of selected) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!detectImageFormat(bytes)) {
          errors.push(`${file.name}: Only valid PNG or JPEG files are supported.`);
          continue;
        }
        const previewUrl = URL.createObjectURL(file);
        activeUrlsRef.current.add(previewUrl);
        added.push({
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          bytes,
          previewUrl,
          naturalWidth: 800,
          naturalHeight: 600,
        });
      } catch {
        errors.push(`${file.name}: Unable to read image bytes.`);
      }
    }

    if (added.length > 0) {
      setImages((prev) => [...prev, ...added]);
    }
    if (errors.length > 0) {
      setError(errors.join(' '));
    }
  }

  function handleImageLoaded(id: string, naturalWidth: number, naturalHeight: number) {
    if (naturalWidth <= 0 || naturalHeight <= 0) return;
    setImages((prev) =>
      prev.map((item) =>
        item.id === id &&
        (item.naturalWidth !== naturalWidth || item.naturalHeight !== naturalHeight)
          ? { ...item, naturalWidth, naturalHeight }
          : item,
      ),
    );
  }

  function handleMove(from: number, to: number) {
    setImages((prev) => reorderImages(prev, from, to));
    setStatusMsg(null);
  }

  function handleRemove(id: string) {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) revokeUrl(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
    setStatusMsg(null);
  }

  async function handleGenerate() {
    setError(null);
    setStatusMsg(null);
    setIsBuilding(true);

    const result = await buildPdfFromImages(
      images.map((i) => ({ name: i.name, bytes: i.bytes })),
      options,
    );
    setIsBuilding(false);

    if (result.error || !result.pdfBytes) {
      setError(result.error ?? 'Failed to build PDF.');
      return;
    }

    const trimmed = outputName.trim() || 'images.pdf';
    const fileName = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
    const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, fileName);
    setStatusMsg(
      `Generated ${fileName} (${formatNumber(result.pageCount)} ${result.pageCount === 1 ? 'page' : 'pages'}, ${formatBytes(blob.size)}).`,
    );
  }

  function handleReset() {
    for (const item of images) {
      revokeUrl(item.previewUrl);
    }
    setImages([]);
    setOptions(DEFAULT_IMAGE_TO_PDF_OPTIONS);
    setOutputName('images.pdf');
    setDragIndex(null);
    setDragOverIndex(null);
    setError(null);
    setStatusMsg(null);
  }

  const totalBytes = images.reduce((sum, img) => sum + img.size, 0);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser — live page sheets show exact paper orientation and
            margins before export. Recommended under ~25–50 MB total.
          </span>
        </div>

        <FileDropzone
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          multiple
          maxSizeBytes={MAX_IMAGE_FILE_BYTES}
          disabled={isBuilding}
          onFilesSelected={(selected) => void handleFilesSelected(selected)}
          onFilesRejected={(rejections) =>
            setError(rejections.map((r) => r.message).join(' · '))
          }
          label="Drop PNG or JPEG images here or click to browse"
          hint="PNG or JPG"
        />

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        <OptionsBar>
          <SelectOption
            label="Page size"
            value={options.pageSize}
            options={PAGE_SIZE_OPTIONS}
            onValueChange={(pageSize) => {
              setOptions((prev) => ({ ...prev, pageSize }));
              setStatusMsg(null);
            }}
            triggerClassName="w-48"
          />

          <SelectOption
            label="Orientation"
            value={options.orientation}
            options={ORIENTATION_OPTIONS}
            disabled={options.pageSize === 'fit'}
            onValueChange={(orientation) => {
              setOptions((prev) => ({ ...prev, orientation }));
              setStatusMsg(null);
            }}
            triggerClassName="w-36"
          />

          <SelectOption
            label="Margins"
            value={options.margin}
            options={MARGIN_OPTIONS}
            onValueChange={(margin) => {
              setOptions((prev) => ({ ...prev, margin }));
              setStatusMsg(null);
            }}
            triggerClassName="w-36"
          />

          {options.pageSize === 'fit' && (
            <span className="text-xs text-muted-foreground">
              Orientation follows each image automatically in Fit mode.
            </span>
          )}
        </OptionsBar>

        {images.length > 0 && (
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">
                  Live PDF Page Sheets ({formatNumber(images.length)})
                </h2>
                <Badge variant="secondary">{formatBytes(totalBytes)}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Each white sheet previews the exact paper aspect ratio, orientation, and margins
              </p>
            </div>

            <ul
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
              aria-label="Image pages"
            >
              {images.map((item, idx) => {
                const placement = computeImagePlacement(
                  item.naturalWidth,
                  item.naturalHeight,
                  options,
                );
                const leftPct = (placement.drawX / placement.pageWidth) * 100;
                const bottomPct = (placement.drawY / placement.pageHeight) * 100;
                const widthPct = (placement.drawWidth / placement.pageWidth) * 100;
                const heightPct = (placement.drawHeight / placement.pageHeight) * 100;

                return (
                  <li
                    key={item.id}
                    draggable={!isBuilding}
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
                      'flex flex-col gap-2.5 rounded-md border bg-background p-3 transition-colors',
                      dragOverIndex === idx && dragIndex !== idx && 'border-ring bg-accent/40',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <GripVertical
                          className="size-4 shrink-0 cursor-grab text-muted-foreground"
                          aria-hidden
                        />
                        <Badge variant="outline" className="font-mono text-xs">
                          Page {idx + 1}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={idx === 0 || isBuilding}
                          onClick={() => handleMove(idx, idx - 1)}
                          aria-label={`Move ${item.name} earlier`}
                        >
                          <ArrowUp aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={idx === images.length - 1 || isBuilding}
                          onClick={() => handleMove(idx, idx + 1)}
                          aria-label={`Move ${item.name} later`}
                        >
                          <ArrowDown aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={isBuilding}
                          onClick={() => handleRemove(item.id)}
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </div>
                    </div>

                    {/* Proportional white PDF page sheet preview */}
                    <div className="flex h-48 items-center justify-center rounded border bg-muted/40 p-3">
                      <div className="flex size-40 items-center justify-center">
                        <div
                          style={{
                            aspectRatio: `${placement.pageWidth} / ${placement.pageHeight}`,
                            height:
                              placement.pageHeight >= placement.pageWidth ? '100%' : 'auto',
                            width:
                              placement.pageWidth > placement.pageHeight ? '100%' : 'auto',
                          }}
                          className="relative overflow-hidden rounded-[2px] border bg-white shadow-xs transition-all"
                        >
                          <img
                            src={item.previewUrl}
                            alt={item.name}
                            onLoad={(e) =>
                              handleImageLoaded(
                                item.id,
                                e.currentTarget.naturalWidth,
                                e.currentTarget.naturalHeight,
                              )
                            }
                            style={{
                              left: `${leftPct}%`,
                              bottom: `${bottomPct}%`,
                              width: `${widthPct}%`,
                              height: `${heightPct}%`,
                            }}
                            className="absolute block object-fill"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{item.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {item.naturalWidth} × {item.naturalHeight} px →{' '}
                        {Math.round(placement.pageWidth)} × {Math.round(placement.pageHeight)} pt ·{' '}
                        {formatBytes(item.size)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4">
              <div className="flex min-w-[14rem] flex-col gap-1.5">
                <Label htmlFor={filenameId}>Output PDF file name</Label>
                <Input
                  id={filenameId}
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="images.pdf"
                />
              </div>

              <Button
                type="button"
                disabled={images.length === 0 || isBuilding}
                onClick={() => void handleGenerate()}
              >
                {isBuilding ? (
                  <>
                    <Loader2 className="animate-spin" aria-hidden />
                    Building PDF…
                  </>
                ) : (
                  <>
                    <Download aria-hidden />
                    Generate & download PDF
                  </>
                )}
              </Button>
            </div>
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
