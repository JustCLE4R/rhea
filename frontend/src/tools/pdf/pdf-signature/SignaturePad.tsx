import { Eraser } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useId, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { exportTrimmed, imageFileToCanvas, renderTypedSignature, SIGNATURE_FONTS, type SignatureImage } from './signature-canvas';

const COLORS = [
  { value: '#111827', label: 'Black' },
  { value: '#1d4ed8', label: 'Blue' },
] as const;

export interface SignaturePadProps {
  /** Called with a new signature (the parent owns and revokes `url`), or null when cleared. */
  onChange: (signature: SignatureImage | null) => void;
}

export function SignaturePad({ onChange }: SignaturePadProps) {
  const typedId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [color, setColor] = useState<string>(COLORS[0].value);
  const [typed, setTyped] = useState('');
  const [font, setFont] = useState<(typeof SIGNATURE_FONTS)[number]['value']>('script');
  const [removeBackground, setRemoveBackground] = useState(true);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadedFile = useRef<File | null>(null);

  const ensureCanvasSize = () => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width * ratio);
    const h = Math.round(rect.height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = color;
    }
    return { canvas, ctx, rect };
  };

  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const setup = ensureCanvasSize();
    if (!setup?.ctx) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = point(event);
    drawing.current = p;
    setup.ctx.beginPath();
    setup.ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
    setup.ctx.fillStyle = color;
    setup.ctx.fill();
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const last = drawing.current;
    const ctx = canvasRef.current?.getContext('2d');
    if (!last || !ctx) return;
    const p = point(event);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.quadraticCurveTo(last.x, last.y, (last.x + p.x) / 2, (last.y + p.y) / 2);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    drawing.current = p;
  };
  const onPointerUp = async () => {
    if (!drawing.current) return;
    drawing.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setHasInk(true);
    onChange(await exportTrimmed(canvas));
  };

  const clearDrawing = () => {
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
    onChange(null);
  };

  const applyTyped = async (text: string, fontValue: string, ink: string) => {
    if (text.trim() === '') {
      onChange(null);
      return;
    }
    const css = SIGNATURE_FONTS.find((f) => f.value === fontValue)?.css ?? SIGNATURE_FONTS[0].css;
    onChange(await exportTrimmed(renderTypedSignature(text, css, ink)));
  };

  const applyUpload = async (file: File | null, removeBg: boolean) => {
    if (!file) return;
    setUploadError(null);
    try {
      const signature = await exportTrimmed(await imageFileToCanvas(file), { removeBackground: removeBg });
      if (!signature) setUploadError('No signature found in the image (it may be blank or entirely light).');
      onChange(signature);
    } catch {
      setUploadError('The image could not be read.');
      onChange(null);
    }
  };

  return (
    <Tabs defaultValue="draw" onValueChange={() => onChange(null)}>
      <TabsList>
        <TabsTrigger value="draw">Draw</TabsTrigger>
        <TabsTrigger value="type">Type</TabsTrigger>
        <TabsTrigger value="upload">Upload</TabsTrigger>
      </TabsList>

      <TabsContent value="draw" className="flex flex-col gap-2 pt-3">
        <div className="relative rounded-md border bg-white">
          <canvas
            ref={canvasRef}
            className="h-40 w-full cursor-crosshair touch-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => void onPointerUp()}
            onPointerCancel={() => void onPointerUp()}
            aria-label="Signature drawing area. Draw with a mouse, pen or finger."
            role="img"
          />
          {!hasInk && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-neutral-400">Sign here</span>}
          <span className="pointer-events-none absolute right-4 bottom-8 left-4 border-b border-dashed border-neutral-300" aria-hidden />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectOption label="Ink" value={color} options={COLORS} onValueChange={setColor} triggerClassName="w-24" />
          <Button variant="outline" size="sm" onClick={clearDrawing}>
            <Eraser aria-hidden />
            Clear
          </Button>
          <span className="text-xs text-muted-foreground">Keyboard users: use the Type or Upload tab.</span>
        </div>
      </TabsContent>

      <TabsContent value="type" className="flex flex-col gap-3 pt-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={typedId}>Your name</Label>
          <Input
            id={typedId}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              void applyTyped(e.target.value, font, color);
            }}
            placeholder="Ada Lovelace"
            maxLength={60}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <SelectOption
            label="Style"
            value={font}
            options={SIGNATURE_FONTS.map(({ value, label }) => ({ value, label }))}
            onValueChange={(value) => {
              setFont(value);
              void applyTyped(typed, value, color);
            }}
            triggerClassName="w-40"
          />
          <SelectOption
            label="Ink"
            value={color}
            options={COLORS}
            onValueChange={(value) => {
              setColor(value);
              void applyTyped(typed, font, value);
            }}
            triggerClassName="w-24"
          />
        </div>
      </TabsContent>

      <TabsContent value="upload" className="flex flex-col gap-3 pt-3">
        <FileDropzone
          accept="image/png,image/jpeg,image/webp"
          maxSizeBytes={10 * 1024 * 1024}
          onFilesSelected={(files) => {
            uploadedFile.current = files[0] ?? null;
            void applyUpload(uploadedFile.current, removeBackground);
          }}
          label="Drop a signature image (PNG, JPEG, WebP)"
          hint="A photo or scan on white paper works best"
        />
        <ToggleOption
          label="Remove white background"
          checked={removeBackground}
          onCheckedChange={(checked) => {
            setRemoveBackground(checked);
            void applyUpload(uploadedFile.current, checked);
          }}
        />
        {uploadError && (
          <p role="alert" className="text-sm text-destructive">
            {uploadError}
          </p>
        )}
      </TabsContent>
    </Tabs>
  );
}
