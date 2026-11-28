import { AlertCircle, Archive, Download, ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { generateFaviconBundle, loadLogoImage } from './canvas';
import {
  DEFAULT_FAVICON_OPTIONS,
  buildFaviconHtmlLinks,
  buildSiteWebmanifest,
  type FaviconGeneratorOptions,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

interface PreviewIconCard {
  fileName: string;
  size: number;
  purposeLabel: string;
  blob: Blob;
  previewUrl: string;
}

interface GeneratedState {
  icons: PreviewIconCard[];
  icoBlob: Blob;
  zipBlob: Blob;
}

export default function FaviconGeneratorTool() {
  const appNameId = useId();
  const shortNameId = useId();
  const themeColorId = useId();
  const bgColorId = useId();

  const urlsRef = useRef<Set<string>>(new Set());
  const jobIdRef = useRef(0);

  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [options, setOptions] = useState<FaviconGeneratorOptions>(DEFAULT_FAVICON_OPTIONS);
  const [generated, setGenerated] = useState<GeneratedState | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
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

  function releaseIcons(list: readonly PreviewIconCard[] | undefined) {
    if (!list) return;
    for (const item of list) {
      URL.revokeObjectURL(item.previewUrl);
      urlsRef.current.delete(item.previewUrl);
    }
  }

  async function rebuildBundle(activeLogo: HTMLImageElement, nextOptions: FaviconGeneratorOptions) {
    const jobId = ++jobIdRef.current;
    setIsBuilding(true);
    setError(null);

    try {
      const bundle = await generateFaviconBundle(activeLogo, nextOptions);
      if (jobId !== jobIdRef.current) return;

      const previewIcons: PreviewIconCard[] = bundle.icons.map((icon) => ({
        fileName: icon.fileName,
        size: icon.size,
        purposeLabel: icon.purposeLabel,
        blob: icon.blob,
        previewUrl: trackUrl(icon.blob),
      }));

      setGenerated((prev) => {
        releaseIcons(prev?.icons);
        return {
          icons: previewIcons,
          icoBlob: bundle.icoBlob,
          zipBlob: bundle.zipBlob,
        };
      });
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to generate favicon package.');
    } finally {
      if (jobId === jobIdRef.current) {
        setIsBuilding(false);
      }
    }
  }

  async function handleFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);
    setIsBuilding(true);

    try {
      const loaded = await loadLogoImage(file);
      setLogo(loaded);
      await rebuildBundle(loaded, options);
    } catch (err) {
      setIsBuilding(false);
      setError(err instanceof Error ? err.message : 'Unable to load logo image.');
    }
  }

  function updateOptions(nextOptions: FaviconGeneratorOptions) {
    setOptions(nextOptions);
    if (logo) {
      void rebuildBundle(logo, nextOptions);
    }
  }

  function handleReset() {
    jobIdRef.current += 1;
    releaseIcons(generated?.icons);
    setLogo(null);
    setGenerated(null);
    setOptions(DEFAULT_FAVICON_OPTIONS);
    setError(null);
    setIsBuilding(false);
  }

  const manifestJson = useMemo(() => buildSiteWebmanifest(options), [options]);
  const htmlHeadTags = useMemo(
    () => buildFaviconHtmlLinks(options.themeColor),
    [options.themeColor],
  );

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/png,image/svg+xml,image/webp,image/jpeg,.png,.svg,.webp,.jpg,.jpeg"
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          label="Drop a square logo (SVG, PNG, or WebP) to generate all favicons"
          hint="Builds real binary favicon.ico (16+32), 180/192/512 PNGs, and site.webmanifest in a single ZIP"
        />

        {/* Options Card */}
        <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={appNameId} className="text-xs text-muted-foreground">
              App Name
            </Label>
            <Input
              id={appNameId}
              value={options.appName}
              onChange={(e) => updateOptions({ ...options, appName: e.target.value })}
              placeholder="My Web App"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={shortNameId} className="text-xs text-muted-foreground">
              Short Name
            </Label>
            <Input
              id={shortNameId}
              value={options.shortName}
              onChange={(e) => updateOptions({ ...options, shortName: e.target.value })}
              placeholder="App"
            />
          </div>

          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={themeColorId} className="text-xs text-muted-foreground">
                Theme color
              </Label>
              <input
                id={themeColorId}
                type="color"
                value={options.themeColor}
                onChange={(e) => updateOptions({ ...options, themeColor: e.target.value })}
                aria-label="Manifest theme color"
                className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-0.5"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={bgColorId} className="text-xs text-muted-foreground">
                Icon fill
              </Label>
              <input
                id={bgColorId}
                type="color"
                disabled={options.transparentBackground}
                value={options.backgroundColor}
                onChange={(e) => updateOptions({ ...options, backgroundColor: e.target.value })}
                aria-label="Icon background fill color"
                className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-0.5 disabled:opacity-40"
              />
            </div>

            <div className="pb-1.5">
              <ToggleOption
                label="Transparent"
                checked={options.transparentBackground}
                onCheckedChange={(transparentBackground) =>
                  updateOptions({ ...options, transparentBackground })
                }
              />
            </div>
          </div>

          <div className="flex flex-col justify-center gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <Label className="text-xs">Padding</Label>
                <span className="font-mono text-muted-foreground">{options.paddingPercent}%</span>
              </div>
              <Slider
                aria-label="Logo padding percentage"
                min={0}
                max={30}
                step={1}
                value={[options.paddingPercent]}
                onValueChange={(v) => {
                  const paddingPercent = v[0];
                  if (paddingPercent !== undefined) updateOptions({ ...options, paddingPercent });
                }}
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <Label className="text-xs">Corner radius</Label>
                <span className="font-mono text-muted-foreground">
                  {options.borderRadiusPercent}%
                </span>
              </div>
              <Slider
                aria-label="Icon corner radius percentage"
                min={0}
                max={50}
                step={1}
                value={[options.borderRadiusPercent]}
                onValueChange={(v) => {
                  const borderRadiusPercent = v[0];
                  if (borderRadiusPercent !== undefined) {
                    updateOptions({ ...options, borderRadiusPercent });
                  }
                }}
              />
            </div>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}

        {generated ? (
          <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Generated Icon Package</h2>
                <p className="text-xs text-muted-foreground">
                  Includes <code className="font-mono">favicon.ico</code> (
                  {formatBytes(generated.icoBlob.size)}), 5 PNG sizes, and{' '}
                  <code className="font-mono">site.webmanifest</code>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBuilding}
                  onClick={() => downloadBlob(generated.icoBlob, 'favicon.ico')}
                >
                  <Download aria-hidden />
                  favicon.ico
                </Button>
                <Button
                  type="button"
                  disabled={isBuilding}
                  onClick={() => downloadBlob(generated.zipBlob, 'favicons-bundle.zip')}
                >
                  {isBuilding ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <Archive aria-hidden />
                  )}
                  Download ZIP ({formatBytes(generated.zipBlob.size)})
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {generated.icons.map((icon) => (
                <div
                  key={icon.fileName}
                  className="flex flex-col justify-between gap-3 rounded-md border bg-muted/20 p-3"
                >
                  <div className="flex h-24 items-center justify-center rounded border bg-background/80 p-2">
                    <img
                      src={icon.previewUrl}
                      alt={icon.fileName}
                      style={{
                        width: Math.min(64, icon.size),
                        height: Math.min(64, icon.size),
                      }}
                      className="object-contain"
                    />
                  </div>
                  <div>
                    <div className="truncate font-mono text-xs font-medium">{icon.fileName}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {icon.purposeLabel} · {formatBytes(icon.blob.size)}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => downloadBlob(icon.blob, icon.fileName)}
                  >
                    <Download aria-hidden />
                    PNG
                  </Button>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-8 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Upload a logo above to render multi-size previews and build favicons.zip.</span>
          </div>
        )}

        <SplitPane>
          <CodeEditor
            label="HTML <head> Tags"
            value={htmlHeadTags}
            language="html"
            readOnly
            minHeightClassName="min-h-52"
          />
          <CodeEditor
            label="site.webmanifest"
            value={manifestJson}
            language="json"
            readOnly
            downloadFileName="site.webmanifest"
            downloadMimeType="application/manifest+json"
            minHeightClassName="min-h-52"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
