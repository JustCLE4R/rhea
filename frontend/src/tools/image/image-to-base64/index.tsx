import { AlertCircle, Download, ImageIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import {
  buildEncodedImageSnippets,
  decodeBase64ToImage,
  type EncodedImageSnippets,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

interface EncodedState {
  fileName: string;
  fileSize: number;
  mimeType: string;
  width: number;
  height: number;
  previewUrl: string;
  snippets: EncodedImageSnippets;
}

interface DecodedPreviewState {
  blob: Blob;
  previewUrl: string;
  mimeType: string;
  extension: string;
  byteSize: number;
  width: number | null;
  height: number | null;
}

export default function ImageToBase64Tool() {
  const urlsRef = useRef<Set<string>>(new Set());
  const decodeJobRef = useRef(0);

  const [activeTab, setActiveTab] = useState<'encode' | 'decode'>('encode');
  const [encoded, setEncoded] = useState<EncodedState | null>(null);
  const [encodeError, setEncodeError] = useState<string | null>(null);

  const [base64Input, setBase64Input] = useState('');
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodedPreview, setDecodedPreview] = useState<DecodedPreviewState | null>(null);

  useEffect(() => {
    const tracked = urlsRef.current;
    return () => {
      for (const u of tracked) {
        URL.revokeObjectURL(u);
      }
      tracked.clear();
    };
  }, []);

  function trackUrl(blob: Blob): string {
    const u = URL.createObjectURL(blob);
    urlsRef.current.add(u);
    return u;
  }

  function releaseUrl(url: string | undefined) {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  }

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setEncodeError(null);

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const mime = file.type || 'image/png';
      const previewUrl = trackUrl(file);

      // Probe natural dimensions safely
      const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
        img.onerror = () => reject(new Error(`"${file.name}" could not be decoded as an image.`));
        img.src = previewUrl;
      });

      const snippets = buildEncodedImageSnippets(bytes, mime, file.name, dims.w, dims.h);
      setEncoded((prev) => {
        releaseUrl(prev?.previewUrl);
        return {
          fileName: file.name,
          fileSize: file.size,
          mimeType: mime,
          width: dims.w,
          height: dims.h,
          previewUrl,
          snippets,
        };
      });
    } catch (err) {
      setEncodeError(err instanceof Error ? err.message : 'Failed to encode image.');
    }
  }

  function handleBase64Change(nextInput: string) {
    setBase64Input(nextInput);
    const jobId = ++decodeJobRef.current;

    const res = decodeBase64ToImage(nextInput);
    if (res.error) {
      setDecodeError(res.error);
      setDecodedPreview((prev) => {
        releaseUrl(prev?.previewUrl);
        return null;
      });
      return;
    }

    setDecodeError(null);
    if (!res.bytes) {
      setDecodedPreview((prev) => {
        releaseUrl(prev?.previewUrl);
        return null;
      });
      return;
    }

    const blob = new Blob([res.bytes], { type: res.mimeType });
    const previewUrl = trackUrl(blob);

    setDecodedPreview((prev) => {
      releaseUrl(prev?.previewUrl);
      return {
        blob,
        previewUrl,
        mimeType: res.mimeType,
        extension: res.extension,
        byteSize: res.bytes?.length ?? 0,
        width: null,
        height: null,
      };
    });

    const probe = new Image();
    probe.onload = () => {
      if (jobId !== decodeJobRef.current) return;
      setDecodedPreview((prev) =>
        prev
          ? {
              ...prev,
              width: probe.naturalWidth || probe.width,
              height: probe.naturalHeight || probe.height,
            }
          : null,
      );
    };
    probe.onerror = () => {
      if (jobId !== decodeJobRef.current) return;
      setDecodeError('Base64 header matched an image format, but the browser could not render the image bytes.');
    };
    probe.src = previewUrl;
  }

  function handleReset() {
    decodeJobRef.current += 1;
    releaseUrl(encoded?.previewUrl);
    releaseUrl(decodedPreview?.previewUrl);
    setEncoded(null);
    setEncodeError(null);
    setBase64Input('');
    setDecodeError(null);
    setDecodedPreview(null);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          if (v === 'encode' || v === 'decode') setActiveTab(v);
        }}
        className="flex flex-col gap-6"
      >
        <TabsList>
          <TabsTrigger value="encode">Image → Base64</TabsTrigger>
          <TabsTrigger value="decode">Base64 → Image</TabsTrigger>
        </TabsList>

        <TabsContent value="encode" className="mt-0 flex flex-col gap-6">
          <FileDropzone
            accept="image/*,.svg,.ico"
            maxSizeBytes={MAX_IMAGE_BYTES}
            onFilesSelected={(files) => void handleFileSelected(files)}
            label="Drop an image here to generate Base64, Data URI, HTML, and CSS"
            hint="PNG, JPEG, WebP, GIF, BMP, ICO, or SVG · Runs locally"
          />

          {encodeError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{encodeError}</span>
            </p>
          )}

          {encoded ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4">
                <div className="flex items-center gap-3">
                  <img
                    src={encoded.previewUrl}
                    alt={encoded.fileName}
                    className="size-14 rounded-md border bg-muted/30 object-contain p-1"
                  />
                  <div>
                    <div className="text-sm font-semibold">{encoded.fileName}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                      <span>{encoded.mimeType}</span>
                      <span>·</span>
                      <span>
                        {encoded.width} × {encoded.height} px
                      </span>
                      <span>·</span>
                      <span>Binary: {formatBytes(encoded.fileSize)}</span>
                      <span>·</span>
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        Base64: {formatBytes(encoded.snippets.base64ByteLength)}
                      </Badge>
                    </div>
                  </div>
                </div>
              </div>

              <SplitPane>
                <CodeTextarea
                  label="Data URI (data:image/...;base64,...)"
                  value={encoded.snippets.dataUri}
                  downloadFileName={`${encoded.fileName}.datauri.txt`}
                  minHeightClassName="min-h-44"
                />
                <CodeTextarea
                  label="Raw Base64"
                  value={encoded.snippets.rawBase64}
                  downloadFileName={`${encoded.fileName}.b64.txt`}
                  minHeightClassName="min-h-44"
                />
              </SplitPane>

              <SplitPane>
                <CodeEditor
                  label="HTML <img> Snippet"
                  value={encoded.snippets.htmlImgTag}
                  language="html"
                  readOnly
                  minHeightClassName="min-h-44"
                />
                <CodeEditor
                  label="CSS background-image Snippet"
                  value={encoded.snippets.cssBackgroundRule}
                  language="css"
                  readOnly
                  minHeightClassName="min-h-44"
                />
              </SplitPane>
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
              <ImageIcon className="size-4" aria-hidden />
              <span>Drop an image above to generate Base64 strings and embed snippets.</span>
            </div>
          )}
        </TabsContent>

        <TabsContent value="decode" className="mt-0 flex flex-col gap-6">
          <SplitPane>
            <CodeTextarea
              label="Paste Base64 or Data URI"
              value={base64Input}
              onChange={handleBase64Change}
              placeholder="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA..."
              error={decodeError}
              minHeightClassName="min-h-80"
            />

            <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-4">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Decoded Image Preview</h2>
                  {decodedPreview && (
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {decodedPreview.mimeType}
                      </Badge>
                      {decodedPreview.width && decodedPreview.height && (
                        <span>
                          {decodedPreview.width} × {decodedPreview.height} px
                        </span>
                      )}
                      <span>{formatBytes(decodedPreview.byteSize)}</span>
                    </div>
                  )}
                </div>

                <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-4">
                  {decodedPreview ? (
                    <img
                      src={decodedPreview.previewUrl}
                      alt="Decoded Base64 preview"
                      className="max-h-72 max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Paste a valid Base64 string or data:image/... URI on the left to preview.
                    </span>
                  )}
                </div>
              </div>

              {decodedPreview && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    onClick={() =>
                      downloadBlob(
                        decodedPreview.blob,
                        `decoded-image.${decodedPreview.extension}`,
                      )
                    }
                  >
                    <Download aria-hidden />
                    Download .{decodedPreview.extension}
                  </Button>
                </div>
              )}
            </div>
          </SplitPane>
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
