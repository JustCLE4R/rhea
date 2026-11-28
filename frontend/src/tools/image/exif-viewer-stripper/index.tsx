import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ImageIcon,
  Loader2,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { inspectImageExif, stripAllMetadataViaCanvas } from './canvas';
import {
  buildCleanFilename,
  type CleanExportMime,
  type MetadataPair,
  type NormalizedExifReport,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const EXPORT_FORMAT_OPTIONS: readonly SelectOptionItem<CleanExportMime>[] = [
  { value: 'image/jpeg', label: 'JPEG (.jpg)' },
  { value: 'image/webp', label: 'WebP (.webp)' },
  { value: 'image/png', label: 'PNG (.png)' },
];

interface InspectedState {
  file: File;
  image: HTMLImageElement;
  width: number;
  height: number;
  previewUrl: string;
  report: NormalizedExifReport;
}

function MetadataGroupCard({ title, items }: { title: string; items: MetadataPair[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
      <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
        {title}
      </h3>
      <dl className="divide-y text-xs">
        {items.map((item) => (
          <div key={item.key} className="flex items-center justify-between gap-4 py-2">
            <dt className="text-muted-foreground">{item.key}</dt>
            <dd className="font-mono font-medium text-right break-all">{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function ExifViewerStripperTool() {
  const filterId = useId();
  const urlsRef = useRef<Set<string>>(new Set());

  const [inspected, setInspected] = useState<InspectedState | null>(null);
  const [cleanMime, setCleanMime] = useState<CleanExportMime>('image/jpeg');
  const [tagQuery, setTagQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isStripping, setIsStripping] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function handleFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;

    setError(null);
    setIsLoading(true);
    try {
      const loaded = await inspectImageExif(file);
      const previewUrl = trackUrl(file);

      const defaultMime: CleanExportMime =
        file.type === 'image/png'
          ? 'image/png'
          : file.type === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg';
      setCleanMime(defaultMime);

      setInspected((prev) => {
        releaseUrl(prev?.previewUrl);
        return {
          file,
          image: loaded.image,
          width: loaded.width,
          height: loaded.height,
          previewUrl,
          report: loaded.report,
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to inspect image metadata.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleStripAndDownload() {
    if (!inspected) return;
    setIsStripping(true);
    setError(null);

    try {
      const cleanBlob = await stripAllMetadataViaCanvas(
        inspected.image,
        inspected.width,
        inspected.height,
        cleanMime,
      );
      downloadBlob(cleanBlob, buildCleanFilename(inspected.file.name, cleanMime));
      toast.success('Downloaded clean metadata-free image');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to strip metadata.');
    } finally {
      setIsStripping(false);
    }
  }

  function handleReset() {
    releaseUrl(inspected?.previewUrl);
    setInspected(null);
    setTagQuery('');
    setError(null);
    setIsLoading(false);
    setIsStripping(false);
  }

  const filteredTags = useMemo(() => {
    if (!inspected) return [];
    const q = tagQuery.trim().toLowerCase();
    if (!q) return inspected.report.allTags;
    return inspected.report.allTags.filter(
      (t) => t.key.toLowerCase().includes(q) || t.value.toLowerCase().includes(q),
    );
  }, [inspected, tagQuery]);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/jpeg,image/png,image/webp,image/tiff,.jpg,.jpeg,.png,.webp,.tif,.tiff"
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          label="Drop a photo (JPEG, TIFF, WebP, or PNG) to inspect or strip EXIF metadata"
          hint="100% browser-local — your photos and GPS coordinates never leave this device"
        />

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}

        {isLoading && (
          <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Reading EXIF, XMP, IPTC, and GPS segments…</span>
          </div>
        )}

        {inspected ? (
          <>
            {/* Accessible GPS Warning Banner (pairs warning color + icons + explicit text) */}
            {inspected.report.hasGps && inspected.report.gps ? (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
              >
                <div className="flex items-center gap-2 font-semibold text-warning text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  <MapPin className="size-4 shrink-0" aria-hidden />
                  <span>Warning: Exact GPS Location Metadata Detected</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  This image embeds geographic coordinates that reveal where the photo was taken:{' '}
                  <strong className="font-mono text-foreground">
                    {inspected.report.gps.decimalLabel}
                  </strong>{' '}
                  ({inspected.report.gps.dmsLabel}
                  {inspected.report.gps.altitudeMeters !== null
                    ? ` · ${inspected.report.gps.altitudeMeters} m altitude`
                    : ''}
                  ). Strip metadata before sharing publicly.
                </p>
                <div>
                  <CopyButton
                    value={inspected.report.gps.decimalLabel}
                    label="Copy coordinates"
                    size="sm"
                  />
                </div>
              </div>
            ) : (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs text-muted-foreground dark:bg-emerald-500/10"
              >
                <CheckCircle2
                  className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
                <span>
                  <strong className="text-foreground">No GPS coordinates found</strong> in{' '}
                  {inspected.file.name}.
                </span>
              </div>
            )}

            {/* Strip Metadata Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4">
              <div className="flex items-center gap-3">
                <img
                  src={inspected.previewUrl}
                  alt={inspected.file.name}
                  className="size-14 rounded-md border bg-muted/30 object-cover"
                />
                <div>
                  <div className="text-sm font-semibold">{inspected.file.name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                    <span>
                      {inspected.width} × {inspected.height} px
                    </span>
                    <span>·</span>
                    <span>{formatBytes(inspected.file.size)}</span>
                    <span>·</span>
                    <Badge variant="secondary">
                      {inspected.report.allTags.length} metadata tags
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <SelectOption
                  label="Clean format"
                  value={cleanMime}
                  options={EXPORT_FORMAT_OPTIONS}
                  onValueChange={setCleanMime}
                  triggerClassName="w-36"
                />
                <Button
                  type="button"
                  disabled={isStripping}
                  onClick={() => void handleStripAndDownload()}
                >
                  {isStripping ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <ShieldCheck aria-hidden />
                  )}
                  Strip All Metadata & Download Clean Image
                </Button>
              </div>
            </div>

            {/* Structured Summary Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <MetadataGroupCard title="Camera & Lens" items={inspected.report.camera} />
              <MetadataGroupCard title="Exposure & Capture" items={inspected.report.exposure} />
              <MetadataGroupCard title="Image Details" items={inspected.report.imageInfo} />
            </div>

            {/* Raw EXIF/XMP/IPTC Tag Table */}
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">
                  All Discovered Tags ({inspected.report.allTags.length})
                </h2>
                {inspected.report.allTags.length > 0 && (
                  <div className="flex items-center gap-2">
                    <Label htmlFor={filterId} className="sr-only">
                      Filter metadata tags
                    </Label>
                    <Input
                      id={filterId}
                      value={tagQuery}
                      onChange={(e) => setTagQuery(e.target.value)}
                      placeholder="Filter tags…"
                      className="h-8 w-48 text-xs"
                    />
                  </div>
                )}
              </div>

              {filteredTags.length > 0 ? (
                <div className="max-h-80 overflow-y-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-muted/80 backdrop-blur-xs">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Tag</th>
                        <th className="px-3 py-2 font-semibold">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {filteredTags.map((tag) => (
                        <tr key={tag.key}>
                          <td className="px-3 py-1.5 font-mono text-muted-foreground">
                            {tag.key}
                          </td>
                          <td className="px-3 py-1.5 font-mono break-all">{tag.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {inspected.report.hasAnyMetadata
                    ? 'No tags match your filter.'
                    : 'This image contains no embedded EXIF, XMP, or IPTC tags.'}
                </p>
              )}
            </section>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Drop a photo above to inspect camera settings, timestamps, and GPS tags.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
