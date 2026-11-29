import { Download, Link2, ShieldAlert } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob, downloadText } from '@/lib/download';
import {
  DEFAULT_QR_RENDER_OPTIONS,
  DEFAULT_VCARD,
  DEFAULT_WIFI,
  buildVCardPayload,
  buildWifiPayload,
  decodeQrPixels,
  generateQrSvg,
  type QrContentMode,
  type QrErrorLevel,
  type QrRenderOptions,
  type VCardConfig,
  type WifiConfig,
  type WifiEncryption,
} from './logic';
import { toolMeta } from './meta';

const SAMPLE_URL = 'https://tools.yudistira.dev';

const ERROR_LEVEL_OPTIONS: readonly { value: QrErrorLevel; label: string }[] = [
  { value: 'L', label: 'Low (7%)' },
  { value: 'M', label: 'Medium (15%)' },
  { value: 'Q', label: 'Quartile (25%)' },
  { value: 'H', label: 'High (30%)' },
];

const WIFI_ENC_OPTIONS: readonly { value: WifiEncryption; label: string }[] = [
  { value: 'WPA', label: 'WPA / WPA2 / WPA3' },
  { value: 'WEP', label: 'WEP' },
  { value: 'nopass', label: 'Open (no password)' },
];

const MAX_SCAN_DIMENSION = 1600;

export default function QrCodeTool() {
  const ids = useId();
  const [mainTab, setMainTab] = useState<'generate' | 'scan'>('generate');
  const [contentMode, setContentMode] = useState<QrContentMode>('text');
  const [textInput, setTextInput] = useState(SAMPLE_URL);
  const [wifi, setWifi] = useState<WifiConfig>(DEFAULT_WIFI);
  const [vcard, setVcard] = useState<VCardConfig>(DEFAULT_VCARD);
  const [renderOpts, setRenderOpts] = useState<QrRenderOptions>(DEFAULT_QR_RENDER_OPTIONS);
  const [outputView, setOutputView] = useState<'preview' | 'svg'>('preview');

  // Scanner state
  const [scanText, setScanText] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    },
    [],
  );

  const payload = useMemo(() => {
    if (contentMode === 'text') return textInput.trim();
    if (contentMode === 'wifi') return buildWifiPayload(wifi).payload;
    return buildVCardPayload(vcard).payload;
  }, [contentMode, textInput, wifi, vcard]);

  const qrResult = useMemo(() => generateQrSvg(payload, renderOpts), [payload, renderOpts]);

  const svgDataUri = useMemo(
    () =>
      qrResult.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrResult.svg)}` : null,
    [qrResult.svg],
  );

  async function handleDownloadPng() {
    if (!payload || qrResult.error) return;
    const canvas = document.createElement('canvas');
    await QRCode.toCanvas(canvas, payload, {
      errorCorrectionLevel: renderOpts.errorCorrectionLevel,
      width: renderOpts.size,
      margin: renderOpts.margin,
      color: { dark: renderOpts.darkColor, light: renderOpts.lightColor },
    });
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, 'qrcode.png');
    }, 'image/png');
  }

  function handleScanFile(files: File[]) {
    const file = files[0];
    if (!file) return;
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setPreviewUrl(url);
    setScanError(null);
    setScanText('');

    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SCAN_DIMENSION / Math.max(img.width, img.height, 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setScanError('Canvas 2D context is unavailable in this browser.');
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      const decoded = decodeQrPixels(imageData.data, width, height);
      setScanText(decoded.text ?? '');
      setScanError(decoded.error);
    };
    img.onerror = () => {
      setScanError('Could not decode image file.');
    };
    img.src = url;
  }

  function reset() {
    setMainTab('generate');
    setContentMode('text');
    setTextInput(SAMPLE_URL);
    setWifi(DEFAULT_WIFI);
    setVcard(DEFAULT_VCARD);
    setRenderOpts(DEFAULT_QR_RENDER_OPTIONS);
    setOutputView('preview');
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPreviewUrl(null);
    setScanText('');
    setScanError(null);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        mainTab === 'generate' ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setContentMode('text');
              setTextInput(SAMPLE_URL);
            }}
          >
            <Link2 aria-hidden />
            Load sample
          </Button>
        ) : undefined
      }
    >
      <Tabs
        value={mainTab}
        onValueChange={(v) => setMainTab(v === 'scan' ? 'scan' : 'generate')}
        className="gap-4"
      >
        <TabsList aria-label="QR tool mode">
          <TabsTrigger value="generate">Generate QR</TabsTrigger>
          <TabsTrigger value="scan">Scan Image</TabsTrigger>
        </TabsList>

        <TabsContent value="generate">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            <div className="flex flex-col gap-4">
              <section
                aria-label="QR content"
                className="flex flex-col gap-4 rounded-lg border bg-card p-4"
              >
                <Tabs
                  value={contentMode}
                  onValueChange={(v) =>
                    setContentMode(v === 'wifi' || v === 'vcard' ? v : 'text')
                  }
                >
                  <TabsList aria-label="Content type">
                    <TabsTrigger value="text">URL / Text</TabsTrigger>
                    <TabsTrigger value="wifi">Wi-Fi</TabsTrigger>
                    <TabsTrigger value="vcard">vCard</TabsTrigger>
                  </TabsList>
                </Tabs>

                {contentMode === 'text' && (
                  <CodeTextarea
                    label="URL or text"
                    value={textInput}
                    onChange={setTextInput}
                    placeholder="https://example.com or plain text…"
                    minHeightClassName="min-h-32"
                  />
                )}

                {contentMode === 'wifi' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-ssid`}>Network name (SSID)</Label>
                      <Input
                        id={`${ids}-ssid`}
                        value={wifi.ssid}
                        onChange={(e) => setWifi({ ...wifi, ssid: e.target.value })}
                        placeholder="MyHomeWiFi"
                      />
                    </div>
                    <SelectOption
                      label="Security"
                      value={wifi.encryption}
                      options={WIFI_ENC_OPTIONS}
                      onValueChange={(encryption) => setWifi({ ...wifi, encryption })}
                      triggerClassName="w-44"
                      className="self-end"
                    />
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label htmlFor={`${ids}-wifipass`}>Password</Label>
                      <Input
                        id={`${ids}-wifipass`}
                        type="password"
                        value={wifi.password}
                        disabled={wifi.encryption === 'nopass'}
                        onChange={(e) => setWifi({ ...wifi, password: e.target.value })}
                        placeholder={wifi.encryption === 'nopass' ? 'None' : 'Wi-Fi password'}
                        autoComplete="off"
                      />
                    </div>
                    <ToggleOption
                      label="Hidden network"
                      checked={wifi.hidden}
                      onCheckedChange={(hidden) => setWifi({ ...wifi, hidden })}
                    />
                  </div>
                )}

                {contentMode === 'vcard' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-fn`}>First name</Label>
                      <Input
                        id={`${ids}-fn`}
                        value={vcard.firstName}
                        onChange={(e) => setVcard({ ...vcard, firstName: e.target.value })}
                        placeholder="Ada"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-ln`}>Last name</Label>
                      <Input
                        id={`${ids}-ln`}
                        value={vcard.lastName}
                        onChange={(e) => setVcard({ ...vcard, lastName: e.target.value })}
                        placeholder="Lovelace"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-org`}>Organization</Label>
                      <Input
                        id={`${ids}-org`}
                        value={vcard.organization}
                        onChange={(e) => setVcard({ ...vcard, organization: e.target.value })}
                        placeholder="Utilix"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-phone`}>Phone</Label>
                      <Input
                        id={`${ids}-phone`}
                        value={vcard.phone}
                        onChange={(e) => setVcard({ ...vcard, phone: e.target.value })}
                        placeholder="+1 555 0100"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-email`}>Email</Label>
                      <Input
                        id={`${ids}-email`}
                        value={vcard.email}
                        onChange={(e) => setVcard({ ...vcard, email: e.target.value })}
                        placeholder="ada@example.com"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-vurl`}>Website</Label>
                      <Input
                        id={`${ids}-vurl`}
                        value={vcard.url}
                        onChange={(e) => setVcard({ ...vcard, url: e.target.value })}
                        placeholder="https://example.com"
                      />
                    </div>
                  </div>
                )}
              </section>

              <section
                aria-label="Appearance options"
                className="flex flex-col gap-4 rounded-lg border bg-card p-4"
              >
                <div className="flex flex-wrap items-center gap-4">
                  <SelectOption
                    label="Error correction"
                    value={renderOpts.errorCorrectionLevel}
                    options={ERROR_LEVEL_OPTIONS}
                    onValueChange={(errorCorrectionLevel) =>
                      setRenderOpts({ ...renderOpts, errorCorrectionLevel })
                    }
                    triggerClassName="w-36"
                  />

                  <div className="flex items-center gap-2">
                    <Label htmlFor={`${ids}-fg`} className="text-sm text-muted-foreground">
                      Foreground
                    </Label>
                    <input
                      id={`${ids}-fg`}
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(renderOpts.darkColor) ? renderOpts.darkColor : '#18181b'}
                      onChange={(e) => setRenderOpts({ ...renderOpts, darkColor: e.target.value })}
                      className="size-8 cursor-pointer rounded border bg-transparent p-0.5"
                    />
                    <Input
                      value={renderOpts.darkColor}
                      onChange={(e) => setRenderOpts({ ...renderOpts, darkColor: e.target.value })}
                      aria-label="Foreground hex color"
                      className="h-8 w-24 font-mono text-xs"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <Label htmlFor={`${ids}-bg`} className="text-sm text-muted-foreground">
                      Background
                    </Label>
                    <input
                      id={`${ids}-bg`}
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(renderOpts.lightColor) ? renderOpts.lightColor : '#ffffff'}
                      onChange={(e) => setRenderOpts({ ...renderOpts, lightColor: e.target.value })}
                      className="size-8 cursor-pointer rounded border bg-transparent p-0.5"
                    />
                    <Input
                      value={renderOpts.lightColor}
                      onChange={(e) => setRenderOpts({ ...renderOpts, lightColor: e.target.value })}
                      aria-label="Background hex color"
                      className="h-8 w-24 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <Label htmlFor={`${ids}-size`}>Size (px)</Label>
                      <span className="font-mono tabular-nums">{renderOpts.size}px</span>
                    </div>
                    <Slider
                      id={`${ids}-size`}
                      min={128}
                      max={600}
                      step={8}
                      value={[renderOpts.size]}
                      onValueChange={([size]) =>
                        size !== undefined && setRenderOpts({ ...renderOpts, size })
                      }
                      aria-label="QR code size"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <Label htmlFor={`${ids}-margin`}>Quiet zone (modules)</Label>
                      <span className="font-mono tabular-nums">{renderOpts.margin}</span>
                    </div>
                    <Slider
                      id={`${ids}-margin`}
                      min={0}
                      max={8}
                      step={1}
                      value={[renderOpts.margin]}
                      onValueChange={([margin]) =>
                        margin !== undefined && setRenderOpts({ ...renderOpts, margin })
                      }
                      aria-label="Quiet zone margin"
                    />
                  </div>
                </div>
              </section>
            </div>

            <section
              aria-label="QR output"
              className="flex flex-col gap-3 rounded-lg border bg-card p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <Tabs
                  value={outputView}
                  onValueChange={(v) => setOutputView(v === 'svg' ? 'svg' : 'preview')}
                >
                  <TabsList aria-label="QR output view" className="h-7">
                    <TabsTrigger value="preview" className="text-xs">
                      Preview
                    </TabsTrigger>
                    <TabsTrigger value="svg" className="text-xs">
                      SVG Code
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={!qrResult.svg}
                    onClick={() => downloadText(qrResult.svg, 'qrcode.svg', 'image/svg+xml')}
                  >
                    <Download aria-hidden />
                    SVG
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={!qrResult.svg}
                    onClick={() => void handleDownloadPng()}
                  >
                    <Download aria-hidden />
                    PNG
                  </Button>
                </div>
              </div>

              {qrResult.error ? (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  <ShieldAlert className="size-4 shrink-0" aria-hidden />
                  {qrResult.error}
                </p>
              ) : outputView === 'preview' ? (
                <div className="flex min-h-72 flex-col items-center justify-center rounded-md border bg-muted/30 p-4">
                  {svgDataUri ? (
                    <img
                      src={svgDataUri}
                      alt="Generated QR code"
                      className="max-w-full rounded shadow-xs"
                      style={{ width: Math.min(renderOpts.size, 320) }}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Enter content to generate a QR code.
                    </p>
                  )}
                </div>
              ) : (
                <CodeEditor
                  label="Raw SVG"
                  language="xml"
                  value={qrResult.svg}
                  readOnly
                  downloadFileName="qrcode.svg"
                  downloadMimeType="image/svg+xml"
                  minHeightClassName="min-h-72"
                />
              )}
            </section>
          </div>
        </TabsContent>

        <TabsContent value="scan" className="flex flex-col gap-4">
          <FileDropzone
            accept="image/*"
            maxSizeBytes={15 * 1024 * 1024}
            onFilesSelected={handleScanFile}
            label="Drop an image containing a QR code, or click to browse"
            hint="PNG, JPG, WebP, or GIF — decoded locally in your browser"
          />

          {scanError && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <ShieldAlert className="size-4 shrink-0" aria-hidden />
              {scanError}
            </p>
          )}

          {(previewUrl || scanText) && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
              {previewUrl && (
                <div className="flex items-center justify-center rounded-lg border bg-card p-3">
                  <img
                    src={previewUrl}
                    alt="Uploaded QR preview"
                    className="max-h-52 max-w-full rounded object-contain"
                  />
                </div>
              )}
              <CodeTextarea
                label="Decoded QR content"
                value={scanText}
                placeholder="Decoded text appears here…"
                minHeightClassName="min-h-44"
              />
            </div>
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
