import {
  Download,
  Eraser,
  FileText,
  Loader2,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import { renderSinglePdfPage, revokePreviewUrls } from '@/lib/pdf-thumbnails';
import {
  EMPTY_EDITABLE_METADATA,
  MAX_PDF_FILE_BYTES,
  formatMetadataJson,
  readPdfMetadata,
  writePdfMetadata,
  type EditablePdfMetadata,
  type InspectedPdfMetadata,
} from './logic';
import { toolMeta } from './meta';

interface SourcePdfState {
  name: string;
  size: number;
  bytes: Uint8Array;
  inspected: InspectedPdfMetadata;
}

export default function PdfMetadataEditorTool() {
  const titleId = useId();
  const authorId = useId();
  const subjectId = useId();
  const keywordsId = useId();
  const creatorId = useId();
  const producerId = useId();

  const activeUrlsRef = useRef<Set<string>>(new Set());
  const previewAbortRef = useRef<AbortController | null>(null);

  const [source, setSource] = useState<SourcePdfState | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [fields, setFields] = useState<EditablePdfMetadata>(EMPTY_EDITABLE_METADATA);
  const [stripDatesAndXmp, setStripDatesAndXmp] = useState(false);
  const [tab, setTab] = useState<'form' | 'json'>('form');
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const urls = activeUrlsRef.current;
    return () => {
      previewAbortRef.current?.abort();
      revokePreviewUrls(urls);
      urls.clear();
    };
  }, []);

  function clearCoverPreview() {
    previewAbortRef.current?.abort();
    revokePreviewUrls(activeUrlsRef.current);
    activeUrlsRef.current.clear();
    setCoverUrl(null);
  }

  const rawJson = useMemo(() => {
    if (!source) return '';
    return formatMetadataJson(
      source.name,
      source.size,
      source.inspected,
      fields,
      stripDatesAndXmp,
    );
  }, [source, fields, stripDatesAndXmp]);

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    clearCoverPreview();
    setError(null);
    setStatusMsg(null);
    setIsLoadingFile(true);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await readPdfMetadata(bytes);
      if (res.error || !res.metadata) {
        setSource(null);
        setError(`${file.name}: ${res.error ?? 'Failed to read metadata.'}`);
      } else {
        setSource({
          name: file.name,
          size: file.size,
          bytes,
          inspected: res.metadata,
        });
        setFields(res.metadata.fields);
        setStripDatesAndXmp(false);

        const controller = new AbortController();
        previewAbortRef.current = controller;
        void renderSinglePdfPage(bytes, 1, {
          maxDimensionPx: 220,
          signal: controller.signal,
        }).then((thumb) => {
          if (controller.signal.aborted || !thumb.preview) return;
          activeUrlsRef.current.add(thumb.preview.objectUrl);
          setCoverUrl(thumb.preview.objectUrl);
        });
      }
    } catch {
      setError(`${file.name}: Unable to read PDF file.`);
    } finally {
      setIsLoadingFile(false);
    }
  }

  function handleStripAll() {
    setFields(EMPTY_EDITABLE_METADATA);
    setStripDatesAndXmp(true);
    setStatusMsg(
      'Cleared all editable fields and enabled date/XMP removal — click "Save & download PDF" to export.',
    );
  }

  function handleRestoreOriginal() {
    if (!source) return;
    setFields(source.inspected.fields);
    setStripDatesAndXmp(false);
    setStatusMsg(null);
  }

  async function handleExport() {
    if (!source) return;
    setError(null);
    setStatusMsg(null);
    setIsSaving(true);

    const res = await writePdfMetadata(source.bytes, fields, { stripDatesAndXmp });
    setIsSaving(false);

    if (res.error || !res.pdfBytes) {
      setError(res.error ?? 'Failed to update PDF metadata.');
      return;
    }

    const base = source.name.replace(/\.pdf$/i, '') || 'document';
    const suffix = stripDatesAndXmp ? 'sanitized' : 'metadata';
    const outName = `${base}-${suffix}.pdf`;
    const blob = new Blob([res.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, outName);
    setStatusMsg(`Saved updated PDF (${formatBytes(blob.size)}) as ${outName}.`);
  }

  function handleReset() {
    clearCoverPreview();
    setSource(null);
    setFields(EMPTY_EDITABLE_METADATA);
    setStripDatesAndXmp(false);
    setTab('form');
    setError(null);
    setStatusMsg(null);
  }

  function updateField(key: keyof EditablePdfMetadata, value: string) {
    setFields((prev) => ({ ...prev, [key]: value }));
    setStatusMsg(null);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser — confidential PDFs and metadata never leave your
            device. Recommended under ~25–50 MB.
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted/30">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={`Cover page of ${source.name}`}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <FileText className="size-4 text-muted-foreground" aria-hidden />
                )}
              </div>

              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{source.name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">
                    {formatNumber(source.inspected.pageCount)}{' '}
                    {source.inspected.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                    {formatBytes(source.size)}
                  </Badge>
                  {source.inspected.hasXmpMetadataStream && (
                    <Badge variant="outline">Contains XMP packet</Badge>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving}
                onClick={handleRestoreOriginal}
              >
                <Undo2 aria-hidden />
                Revert fields
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving}
                onClick={handleStripAll}
              >
                <Eraser aria-hidden />
                Strip all metadata
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving}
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
            <span>Reading PDF metadata dictionary…</span>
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

        {source && (
          <Tabs
            value={tab}
            onValueChange={(v) => {
              if (v === 'form' || v === 'json') setTab(v);
            }}
            className="flex flex-col gap-4"
          >
            <TabsList>
              <TabsTrigger value="form">Metadata Editor</TabsTrigger>
              <TabsTrigger value="json">Raw JSON View</TabsTrigger>
            </TabsList>

            <TabsContent value="form" className="mt-0 flex flex-col gap-4">
              <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={titleId}>Title</Label>
                    <Input
                      id={titleId}
                      value={fields.title}
                      onChange={(e) => updateField('title', e.target.value)}
                      placeholder="(empty)"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={authorId}>Author</Label>
                    <Input
                      id={authorId}
                      value={fields.author}
                      onChange={(e) => updateField('author', e.target.value)}
                      placeholder="(empty)"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={subjectId}>Subject</Label>
                    <Input
                      id={subjectId}
                      value={fields.subject}
                      onChange={(e) => updateField('subject', e.target.value)}
                      placeholder="(empty)"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={keywordsId}>Keywords (comma-separated)</Label>
                    <Input
                      id={keywordsId}
                      value={fields.keywords}
                      onChange={(e) => updateField('keywords', e.target.value)}
                      placeholder="e.g. report, finance, 2026"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={creatorId}>Creator Application</Label>
                    <Input
                      id={creatorId}
                      value={fields.creator}
                      onChange={(e) => updateField('creator', e.target.value)}
                      placeholder="(empty)"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={producerId}>PDF Producer</Label>
                    <Input
                      id={producerId}
                      value={fields.producer}
                      onChange={(e) => updateField('producer', e.target.value)}
                      placeholder="(empty)"
                    />
                  </div>
                </div>

                <div className="grid gap-2 rounded-md border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground sm:grid-cols-2">
                  <div>
                    <span className="font-medium text-foreground">Original Creation Date:</span>{' '}
                    {source.inspected.creationDate ?? 'Not set'}
                  </div>
                  <div>
                    <span className="font-medium text-foreground">Original Modified Date:</span>{' '}
                    {source.inspected.modificationDate ?? 'Not set'}
                  </div>
                </div>

                <OptionsBar className="justify-between">
                  <ToggleOption
                    label="Strip Creation/Modification dates & XMP XML packet"
                    checked={stripDatesAndXmp}
                    onCheckedChange={(checked) => {
                      setStripDatesAndXmp(checked);
                      setStatusMsg(null);
                    }}
                  />

                  <Button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleExport()}
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="animate-spin" aria-hidden />
                        Saving PDF…
                      </>
                    ) : (
                      <>
                        <Download aria-hidden />
                        Save & download PDF
                      </>
                    )}
                  </Button>
                </OptionsBar>
              </div>
            </TabsContent>

            <TabsContent value="json" className="mt-0">
              <CodeEditor
                label="Metadata JSON Inspection"
                language="json"
                value={rawJson}
                readOnly
                minHeight="20rem"
                downloadFileName="pdf-metadata.json"
              />
            </TabsContent>
          </Tabs>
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
