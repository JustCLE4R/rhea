import { AlertTriangle, ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob } from '@/lib/download';
import { renderSinglePdfPage, revokePreviewUrls } from '@/lib/pdf-thumbnails';
import { applySignature, MAX_PDF_BYTES, parsePageSelection, signedFileName } from './logic';
import { toolMeta } from './meta';
import { SignaturePad } from './SignaturePad';
import type { SignatureImage } from './signature-canvas';

type Scope = 'current' | 'all' | 'custom';
const DEFAULT_PLACEMENT = { x: 0.6, y: 0.8, w: 0.25 };
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const today = () => new Date().toISOString().slice(0, 10);

export default function PdfSignatureTool() {
  const widthId = useId();
  const customId = useId();
  const captionId = useId();
  const [pdf, setPdf] = useState<{ name: string; bytes: Uint8Array; pageCount: number } | null>(null);
  const [page, setPage] = useState(1);
  const [pageImage, setPageImage] = useState<string | null>(null);
  const [signature, setSignature] = useState<SignatureImage | null>(null);
  const [placement, setPlacement] = useState(DEFAULT_PLACEMENT);
  const [scope, setScope] = useState<Scope>('current');
  const [custom, setCustom] = useState('');
  const [captionOn, setCaptionOn] = useState(false);
  const [caption, setCaption] = useState(() => `Signed ${today()}`);
  const [busy, setBusy] = useState<'loading' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const urls = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    const owned = urls.current;
    return () => {
      abortRef.current?.abort();
      revokePreviewUrls(owned);
    };
  }, []);

  const track = (url: string) => urls.current.add(url);
  const release = (url: string | null | undefined) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  };

  const showPage = async (bytes: Uint8Array, pageNumber: number) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const result = await renderSinglePdfPage(bytes, pageNumber, { maxDimensionPx: 900, signal: controller.signal });
    if (controller.signal.aborted || !result.preview) {
      if (result.preview) URL.revokeObjectURL(result.preview.objectUrl);
      if (result.error && !controller.signal.aborted) setError(result.error);
      return result.totalPages;
    }
    track(result.preview.objectUrl);
    setPageImage((old) => {
      release(old);
      return result.preview?.objectUrl ?? null;
    });
    return result.totalPages;
  };

  const onFile = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setBusy('loading');
    setError(null);
    setStatus(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const total = await showPage(bytes, 1);
      if (total < 1) {
        setPdf(null);
        setError(`${file.name}: this file could not be read as a PDF (it may be encrypted or corrupted).`);
      } else {
        setPdf({ name: file.name, bytes, pageCount: total });
        setPage(1);
      }
    } finally {
      setBusy(null);
    }
  };

  const goTo = (next: number) => {
    if (!pdf) return;
    const target = clamp(next, 1, pdf.pageCount);
    setPage(target);
    void showPage(pdf.bytes, target);
  };

  const onSignature = (next: SignatureImage | null) => {
    setSignature((old) => {
      release(old?.url);
      return next;
    });
    if (next) track(next.url);
  };

  // Drag the signature overlay; positions are fractions of the page preview.
  const onOverlayDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    const stage = stageRef.current?.getBoundingClientRect();
    if (!stage) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { dx: (event.clientX - stage.left) / stage.width - placement.x, dy: (event.clientY - stage.top) / stage.height - placement.y };
  };
  const onOverlayMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const stage = stageRef.current?.getBoundingClientRect();
    if (!drag.current || !stage) return;
    const { dx, dy } = drag.current;
    setPlacement((p) => ({ ...p, x: clamp((event.clientX - stage.left) / stage.width - dx, 0, 1 - p.w), y: clamp((event.clientY - stage.top) / stage.height - dy, 0, 0.98) }));
  };
  const onOverlayKey = (event: KeyboardEvent<HTMLImageElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setPlacement((p) => ({ ...p, x: clamp(p.x + move[0], 0, 1 - p.w), y: clamp(p.y + move[1], 0, 0.98) }));
  };

  const selection = pdf
    ? scope === 'current'
      ? { pages: [page], error: null }
      : scope === 'all'
        ? parsePageSelection('all', pdf.pageCount)
        : parsePageSelection(custom, pdf.pageCount)
    : { pages: [], error: null };

  const save = async () => {
    if (!pdf || !signature || selection.pages.length === 0) return;
    setBusy('saving');
    setError(null);
    const result = await applySignature(pdf.bytes, signature.bytes, { pages: selection.pages, xFraction: placement.x, yFraction: placement.y, widthFraction: placement.w, caption: captionOn ? caption : null });
    setBusy(null);
    if (!result.bytes) {
      setError(result.error ?? 'The PDF could not be saved.');
      return;
    }
    downloadBlob(new Blob([result.bytes.slice().buffer], { type: 'application/pdf' }), signedFileName(pdf.name));
    setStatus(`Signature added to ${selection.pages.length} ${selection.pages.length === 1 ? 'page' : 'pages'}.`);
  };

  const reset = () => {
    abortRef.current?.abort();
    revokePreviewUrls(urls.current);
    urls.current.clear();
    setPdf(null);
    setPage(1);
    setPageImage(null);
    setSignature(null);
    setPlacement(DEFAULT_PLACEMENT);
    setScope('current');
    setCustom('');
    setCaptionOn(false);
    setCaption(`Signed ${today()}`);
    setError(null);
    setStatus(null);
  };

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div role="note" className="flex gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <p>
          This places a <strong>visual image</strong> of a signature on the page. It is <strong>not</strong> a cryptographic or certificate-based digital signature (such
          as PAdES): it does not prove who signed, does not lock the document, and may not be legally binding where a qualified electronic signature is required.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section aria-label="Signature" className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold">1. Create your signature</h2>
          <SignaturePad onChange={onSignature} />
          {signature && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Preview</span>
              <img src={signature.url} alt="Your signature" className="max-h-24 w-fit rounded border bg-[repeating-conic-gradient(#f3f4f6_0_25%,#fff_0_50%)] bg-[length:16px_16px] p-1" />
            </div>
          )}

          <h2 className="pt-2 text-sm font-semibold">2. Choose pages</h2>
          <fieldset className="flex flex-col gap-2 text-sm" disabled={!pdf}>
            <legend className="sr-only">Pages to sign</legend>
            {(['current', 'all', 'custom'] as const).map((value) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" name="scope" value={value} checked={scope === value} onChange={() => setScope(value)} className="size-4 accent-primary" />
                {value === 'current' ? `This page (${page})` : value === 'all' ? 'All pages' : 'Custom pages'}
              </label>
            ))}
            {scope === 'custom' && (
              <div className="flex flex-col gap-1 pl-6">
                <Label htmlFor={customId} className="sr-only">
                  Custom pages
                </Label>
                <Input id={customId} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 1, 3-5, last" aria-invalid={Boolean(selection.error) || undefined} />
                {selection.error && custom !== '' && <span className="text-xs text-destructive">{selection.error}</span>}
              </div>
            )}
          </fieldset>

          <ToggleOption label="Add a caption under the signature" checked={captionOn} onCheckedChange={setCaptionOn} />
          {captionOn && (
            <div className="flex flex-col gap-1">
              <Label htmlFor={captionId} className="sr-only">
                Caption
              </Label>
              <Input id={captionId} value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={120} />
              <span className="text-xs text-muted-foreground">Latin characters only (standard PDF font).</span>
            </div>
          )}

          <Button onClick={() => void save()} disabled={!pdf || !signature || selection.pages.length === 0 || busy !== null}>
            {busy === 'saving' ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
            Sign &amp; download PDF
          </Button>
          {status && (
            <p role="status" className="text-sm text-success">
              <span className="text-foreground">{status}</span>
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </section>

        <section aria-label="Document" className="flex flex-col gap-3">
          {!pdf ? (
            <FileDropzone accept="application/pdf,.pdf" maxSizeBytes={MAX_PDF_BYTES} onFilesSelected={(files) => void onFile(files)} label="Drop the PDF to sign" hint="Up to 50 MB · stays on your device" />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Button variant="outline" size="icon" className="size-8" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
                  <ChevronLeft aria-hidden />
                </Button>
                <span className="tabular-nums" role="status">
                  Page {page} / {pdf.pageCount}
                </span>
                <Button variant="outline" size="icon" className="size-8" onClick={() => goTo(page + 1)} disabled={page >= pdf.pageCount} aria-label="Next page">
                  <ChevronRight aria-hidden />
                </Button>
                <span className="ml-auto truncate text-xs text-muted-foreground">{pdf.name}</span>
              </div>
              <div className="flex items-center gap-3">
                <Label htmlFor={widthId} className="text-sm whitespace-nowrap">
                  Signature size
                </Label>
                <input
                  id={widthId}
                  type="range"
                  min={5}
                  max={60}
                  value={Math.round(placement.w * 100)}
                  onChange={(e) => setPlacement((p) => ({ ...p, w: Number(e.target.value) / 100, x: Math.min(p.x, 1 - Number(e.target.value) / 100) }))}
                  className="w-full accent-primary"
                />
              </div>
              <div ref={stageRef} className="relative mx-auto w-full max-w-2xl overflow-hidden rounded-md border bg-white shadow-sm">
                {pageImage ? <img src={pageImage} alt={`Page ${page} of ${pdf.name}`} className="block w-full select-none" draggable={false} /> : <div className="aspect-[3/4] w-full animate-pulse bg-muted" />}
                {signature && pageImage && (
                  <img
                    src={signature.url}
                    alt="Signature position. Drag, or use the arrow keys to move it."
                    tabIndex={0}
                    draggable={false}
                    onPointerDown={onOverlayDown}
                    onPointerMove={onOverlayMove}
                    onPointerUp={() => (drag.current = null)}
                    onKeyDown={onOverlayKey}
                    className="absolute cursor-move touch-none rounded-sm outline-2 outline-offset-2 outline-primary/60 outline-dashed focus-visible:outline-primary focus-visible:outline-solid"
                    style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: `${placement.w * 100}%` }}
                  />
                )}
              </div>
              <p className="text-xs text-muted-foreground">Drag the signature into place (arrow keys move it; hold Shift for bigger steps). The same position is used on every selected page.</p>
            </>
          )}
          {busy === 'loading' && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Opening PDF…
            </p>
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
