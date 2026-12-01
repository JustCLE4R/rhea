import { Download, FileWarning, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { type PdfPagePreview, renderPdfThumbnails, revokePreviewUrls } from '@/lib/pdf-thumbnails';
import { FieldInput } from './FieldInput';
import { type FieldValue, fillForm, filledFileName, type FormFieldInfo, inspectForm, MAX_PDF_BYTES, missingRequired, validateValue } from './logic';
import { toolMeta } from './meta';

interface Source {
  name: string;
  size: number;
  bytes: Uint8Array;
  fields: FormFieldInfo[];
  pageCount: number;
}

const PREVIEW_DELAY_MS = 900;
const PREVIEW_PAGES = 12;

export default function PdfFormFillerTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [flatten, setFlatten] = useState(false);
  const [previews, setPreviews] = useState<PdfPagePreview[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<{ name: string; message: string }[]>([]);
  const urlsRef = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      abortRef.current?.abort();
      revokePreviewUrls(urls);
      urls.clear();
    };
  }, []);

  const renderPreview = async (bytes: Uint8Array) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPreviewing(true);
    const outcome = await renderPdfThumbnails({ pdfBytes: bytes, maxPages: PREVIEW_PAGES, maxDimensionPx: 420, signal: controller.signal });
    if (controller.signal.aborted) {
      revokePreviewUrls(outcome.previews.map((p) => p.objectUrl));
      return;
    }
    revokePreviewUrls(urlsRef.current);
    urlsRef.current = new Set(outcome.previews.map((p) => p.objectUrl));
    setPreviews(outcome.previews);
    setPreviewing(false);
  };

  // Live preview: handlers record a request; this effect re-fills and re-renders shortly after the
  // last change (state updates happen asynchronously in the promise, never in the effect body).
  const [previewRequest, setPreviewRequest] = useState<{ source: Source; values: Record<string, FieldValue>; flatten: boolean } | null>(null);
  useEffect(() => {
    if (!previewRequest) return undefined;
    const timer = setTimeout(() => {
      void fillForm(previewRequest.source.bytes, previewRequest.values, { flatten: previewRequest.flatten }).then((result) => {
        if (result.bytes) void renderPreview(result.bytes);
      });
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [previewRequest]);
  const schedulePreview = (current: Source, nextValues: Record<string, FieldValue>, nextFlatten: boolean) =>
    setPreviewRequest({ source: current, values: nextValues, flatten: nextFlatten });

  const onFile = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    setProblems([]);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await inspectForm(bytes);
      if (result.error) {
        setSource(null);
        setError(`${file.name}: ${result.error}`);
        return;
      }
      const initial = Object.fromEntries(result.fields.map((f) => [f.name, f.value]));
      const next = { name: file.name, size: file.size, bytes, fields: result.fields, pageCount: result.pageCount };
      setSource(next);
      setValues(initial);
      setFlatten(false);
      void renderPreview(bytes);
    } catch {
      setError(`${file.name}: the file could not be read.`);
    } finally {
      setLoading(false);
    }
  };

  const setValue = (name: string, value: FieldValue) => {
    if (!source) return;
    const next = { ...values, [name]: value };
    setValues(next);
    schedulePreview(source, next, flatten);
  };

  const onFlatten = (checked: boolean) => {
    setFlatten(checked);
    if (source) schedulePreview(source, values, checked);
  };

  const fieldErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    for (const field of source?.fields ?? []) {
      const message = validateValue(field, values[field.name] ?? field.value);
      if (message) errors[field.name] = message;
    }
    return errors;
  }, [source, values]);
  const missing = source ? missingRequired(source.fields, values) : [];
  const editable = source?.fields.filter((f) => !f.readOnly && f.kind !== 'button' && f.kind !== 'signature' && f.kind !== 'unknown').length ?? 0;
  const byPage = useMemo(() => {
    const groups = new Map<string, FormFieldInfo[]>();
    for (const field of source?.fields ?? []) {
      const key = field.page ? `Page ${field.page}` : 'Other';
      groups.set(key, [...(groups.get(key) ?? []), field]);
    }
    return [...groups.entries()];
  }, [source]);

  const save = async () => {
    if (!source) return;
    setSaving(true);
    setError(null);
    const changed = Object.fromEntries(source.fields.filter((f) => !f.readOnly).map((f) => [f.name, values[f.name] ?? f.value]));
    const result = await fillForm(source.bytes, changed, { flatten });
    setSaving(false);
    setProblems(result.problems);
    if (!result.bytes) {
      setError(result.error ?? 'The PDF could not be saved.');
      return;
    }
    downloadBlob(new Blob([result.bytes.slice().buffer], { type: 'application/pdf' }), filledFileName(source.name, flatten));
  };

  const reset = () => {
    abortRef.current?.abort();
    revokePreviewUrls(urlsRef.current);
    urlsRef.current.clear();
    setSource(null);
    setValues({});
    setFlatten(false);
    setPreviews([]);
    setError(null);
    setProblems([]);
  };

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <FileDropzone accept="application/pdf,.pdf" maxSizeBytes={MAX_PDF_BYTES} onFilesSelected={(files) => void onFile(files)} label="Drop a fillable PDF here or click to choose" hint="Up to 50 MB · processed locally" />
      {loading && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Reading form fields…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {source && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section aria-label="Form fields" className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground" role="status">
              {source.name} · {formatBytes(source.size)} · {source.pageCount} pages · {source.fields.length} fields ({editable} editable)
            </p>
            {source.fields.length === 0 ? (
              <div className="flex gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
                <FileWarning className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                <p>This PDF has no fillable (AcroForm) fields. Scanned forms and XFA-only forms cannot be filled here.</p>
              </div>
            ) : (
              byPage.map(([page, fields]) => (
                <fieldset key={page} className="flex flex-col gap-3 rounded-lg border p-4">
                  <legend className="px-1 text-sm font-medium">{page}</legend>
                  {fields.map((field) => (
                    <FieldInput key={field.name} field={field} value={values[field.name] ?? field.value} error={fieldErrors[field.name] ?? null} onChange={(v) => setValue(field.name, v)} />
                  ))}
                </fieldset>
              ))
            )}
            <div className="flex flex-col gap-3 rounded-lg border p-4">
              <ToggleOption label="Flatten form" checked={flatten} onCheckedChange={onFlatten} hint="Burns values into the page; fields are no longer editable" />
              {missing.length > 0 && <p className="text-xs text-warning">Required fields still empty: {missing.join(', ')}</p>}
              <Button onClick={() => void save()} disabled={saving || source.fields.length === 0 || Object.keys(fieldErrors).length > 0}>
                {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
                Save &amp; download PDF
              </Button>
              {problems.length > 0 && (
                <ul role="alert" className="list-disc pl-5 text-xs text-destructive">
                  {problems.map((p) => (
                    <li key={p.name}>
                      <span className="font-mono">{p.name}</span>: {p.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section aria-label="Live preview" className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-sm font-medium">
              Live preview
              {previewing && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Updating preview" />}
            </p>
            <div className="flex max-h-[48rem] flex-col gap-3 overflow-auto rounded-lg border bg-muted/30 p-3">
              {previews.map((preview) => (
                <img key={preview.objectUrl} src={preview.objectUrl} alt={`Page ${preview.pageNumber} preview`} className="mx-auto w-full max-w-md rounded border bg-white shadow-sm" />
              ))}
              {previews.length === 0 && !previewing && <p className="text-sm text-muted-foreground">Page previews appear here.</p>}
              {source.pageCount > PREVIEW_PAGES && <p className="text-center text-xs text-muted-foreground">Showing the first {PREVIEW_PAGES} of {source.pageCount} pages.</p>}
            </div>
          </section>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Your PDF never leaves this device. Text with characters outside the Latin set needs a form that embeds a Unicode font.</p>
    </ToolPageShell>
  );
}
