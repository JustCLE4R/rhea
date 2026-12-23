import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  CopyPlus,
} from 'lucide-react';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { downloadBlob } from '@/lib/download';
import { breakCoalescing, canRedo, canUndo, commit, createHistory, redo, undo } from '@/lib/editor-history';
import { canCopyImage, copyImageToClipboard } from '@/lib/image-canvas';
import { EXPORT_FORMATS, EXPORT_SCALES, exportFormat, planExport, type ExportFormat, type ExportScale } from '@/lib/image-export';
import { cn } from '@/lib/utils';
import {
  buildScene,
  createMeasurer,
  decodeBackgroundPicture,
  drawDocument,
  ensureDocumentFonts,
  exportDocument,
  type BackgroundPicture,
} from './canvas';
import { BUNDLED_FONT_COUNT, LICENSE_LOADERS } from './fonts';
import {
  FONT_CATALOG,
  MAX_BG_IMAGE_BYTES,
  MAX_LAYERS,
  MAX_TEXT_LENGTH,
  SIZE_PRESETS,
  THEMES,
  addLayer,
  applyTheme,
  createDocument,
  deleteLayer,
  describeCanvas,
  drawableLayers,
  duplicateLayer,
  exportFileName,
  findLayer,
  fontDef,
  hitTest,
  layerBounds,
  moveLayer,
  normalizeSelection,
  nudgeLayer,
  selectionAfterDelete,
  setCustomSize,
  setLayerVisible,
  setPadding,
  setRadius,
  setSizePreset,
  snapToCentre,
  updateBackground,
  updateLayer,
  type Align,
  type Background,
  type Doc,
  type Fill,
  type FontId,
  type SizePreset,
  type TextLayer,
} from './logic';
import { toolMeta } from './meta';

const PREVIEW_MAX_SIDE = 1100;
const NUDGE = 1;
const NUDGE_BIG = 10;

interface DragState {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

// ---------------------------------------------------------------------------------------------
// Small form pieces
// ---------------------------------------------------------------------------------------------

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const solid = value.length === 4 ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}` : value.slice(0, 7);
  const alpha = value.length === 9 ? value.slice(7) : '';
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <input
        id={id}
        type="color"
        value={solid}
        onChange={(event) => onChange(`${event.target.value}${alpha}`)}
        className="h-8 w-14 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
      />
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}

/** A slider with a number box beside it; both change the same value. */
function NumberField({ label, value, min, max, step = 1, unit, onChange }: NumberFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id} className="text-sm">
          {label}
        </Label>
        <div className="flex items-center gap-1">
          <Input
            id={id}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            value={Number.isFinite(value) ? value : ''}
            onChange={(event) => {
              const next = event.target.valueAsNumber;
              if (Number.isFinite(next)) onChange(next);
            }}
            className="h-8 w-20 text-right"
          />
          {unit && <span className="w-5 text-xs text-muted-foreground">{unit}</span>}
        </div>
      </div>
      <Slider
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={[Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))]}
        onValueChange={(next) => {
          const first = next[0];
          if (first !== undefined) onChange(first);
        }}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// The tool
// ---------------------------------------------------------------------------------------------

export default function TextToImageTool() {
  const [history, setHistory] = useState(() => createHistory<Doc>(createDocument()));
  const [selectedId, setSelectedId] = useState<string | null>('l1');
  const [picture, setPicture] = useState<BackgroundPicture | null>(null);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scale, setScale] = useState<ExportScale>(2);
  const [quality, setQuality] = useState(0.92);
  const [jpegBackground, setJpegBackground] = useState('#ffffff');
  const [busy, setBusy] = useState<'export' | 'copy' | 'image' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [readyKey, setReadyKey] = useState('');
  const [fontError, setFontError] = useState<string | null>(null);
  const [guides, setGuides] = useState({ x: false, y: false });
  const [licences, setLicences] = useState<{ id: FontId; text: string }[] | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const pictureRef = useRef<BackgroundPicture | null>(null);

  const doc = history.present;
  const selected = normalizeSelection(doc, selectedId);
  const layer = findLayer(doc, selected);

  // Fonts the visible layers use. Only those are fetched, and only when this tool is open.
  const usedFontKey = useMemo(() => [...new Set(drawableLayers(doc).map((item) => item.fontId))].sort().join(','), [doc]);
  const fontsLoading = readyKey !== usedFontKey;

  useEffect(() => {
    let cancelled = false;
    void ensureDocumentFonts(doc).then((failed) => {
      if (cancelled) return;
      setFontError(failed.length > 0 ? `Could not load ${failed.map((id) => fontDef(id).label).join(', ')}. The preview uses a fallback font and export is blocked until it loads.` : null);
      setReadyKey(usedFontKey);
    });
    return () => {
      cancelled = true;
    };
    // `doc` is read only through `usedFontKey`'s fonts; re-running for every keystroke would be wasted work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usedFontKey]);

  const scene = useMemo(() => {
    // Text widths depend on the loaded fonts: measure again once they are ready (`readyKey` changes).
    void readyKey;
    return buildScene(doc, createMeasurer());
  }, [doc, readyKey]);
  const previewScale = Math.min(1, PREVIEW_MAX_SIDE / scene.size.width, PREVIEW_MAX_SIDE / scene.size.height);
  const previewWidth = Math.max(1, Math.round(scene.size.width * previewScale));
  const previewHeight = Math.max(1, Math.round(scene.size.height * previewScale));
  const canvasLabel = describeCanvas(doc, scene.size);
  const plan = planExport(scene.size.width, scene.size.height, scale);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.width = previewWidth;
    canvas.height = previewHeight;
    drawDocument(ctx, doc, scene, { scale: previewScale, picture });
  }, [doc, scene, picture, previewScale, previewWidth, previewHeight]);

  // The picture bitmap is GPU/CPU memory: release it on replace and on unmount.
  useEffect(() => {
    pictureRef.current = picture;
  }, [picture]);
  useEffect(
    () => () => {
      pictureRef.current?.bitmap.close();
    },
    [],
  );

  // --- editing helpers ---------------------------------------------------------------------

  const edit = (change: (current: Doc) => Doc, key: string | null = null) => {
    setHistory((current) => commit(current, change(current.present), key));
  };
  const editLayer = (patch: Partial<TextLayer>, key: string | null = null) => {
    if (!selected) return;
    const fieldKey = key ?? `layer:${selected}:${Object.keys(patch).join('+')}`;
    edit((current) => updateLayer(current, selected, patch), fieldKey);
  };
  const endEditRun = () => setHistory((current) => breakCoalescing(current));

  const doUndo = () => setHistory((current) => undo(current));
  const doRedo = () => setHistory((current) => redo(current));

  const onGlobalKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      doUndo();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      doRedo();
    }
  });
  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => onGlobalKey(event);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const loadPicture = async (file: File) => {
    setBusy('image');
    setError(null);
    try {
      const next = await decodeBackgroundPicture(file);
      setPicture((previous) => {
        previous?.bitmap.close();
        return next;
      });
      edit((current) => updateBackground(current, { kind: 'image', fit: current.background.kind === 'image' ? current.background.fit : 'cover', color: current.background.kind === 'image' ? current.background.color : '#111827' }));
      setStatus(`Background picture set (${next.width} × ${next.height} px).`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The picture could not be used.');
    } finally {
      setBusy(null);
    }
  };

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName))) return;
    const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith('image/'));
    if (!file) return;
    event.preventDefault();
    void loadPicture(file);
  });
  useEffect(() => {
    const handler = (event: ClipboardEvent) => onPaste(event);
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, []);

  const removePicture = () => {
    setPicture((previous) => {
      previous?.bitmap.close();
      return null;
    });
    edit((current) => updateBackground(current, { kind: 'solid', color: '#ffffff' }));
  };

  const reset = () => {
    setHistory(createHistory<Doc>(createDocument()));
    setSelectedId('l1');
    setPicture((previous) => {
      previous?.bitmap.close();
      return null;
    });
    setFormat('png');
    setScale(2);
    setQuality(0.92);
    setJpegBackground('#ffffff');
    setError(null);
    setStatus(null);
    setGuides({ x: false, y: false });
  };

  // --- canvas interaction ------------------------------------------------------------------

  const toUnits = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * scene.size.width - scene.size.width / 2,
      y: ((event.clientY - rect.top) / rect.height) * scene.size.height - scene.size.height / 2,
    };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const point = toUnits(event);
    const hit = hitTest(doc, scene.layouts, point.x, point.y);
    setSelectedId(hit);
    if (!hit) return;
    const target = findLayer(doc, hit);
    if (!target) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id: hit, pointerId: event.pointerId, startX: point.x, startY: point.y, originX: target.x, originY: target.y };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = toUnits(event);
    const snap = snapToCentre(drag.originX + point.x - drag.startX, drag.originY + point.y - drag.startY, 8 / previewScale);
    setGuides({ x: snap.snappedX, y: snap.snappedY });
    edit((current) => updateLayer(current, drag.id, { x: snap.x, y: snap.y }), `move:${drag.id}`);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setGuides({ x: false, y: false });
    endEditRun();
  };

  const onCanvasKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!selected) return;
    const step = event.shiftKey ? NUDGE_BIG : NUDGE;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      edit((current) => nudgeLayer(current, selected, move[0], move[1]), `nudge:${selected}`);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      removeLayer(selected);
    }
  };
  const onCanvasKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key.startsWith('Arrow')) endEditRun();
  };

  // --- layer list --------------------------------------------------------------------------

  const addNewLayer = () => {
    const result = addLayer(doc);
    if (result.id === null) {
      setError(`A design can have at most ${MAX_LAYERS} text layers.`);
      return;
    }
    setError(null);
    setHistory((current) => commit(current, result.doc));
    setSelectedId(result.id);
  };
  const copyLayer = (id: string) => {
    const result = duplicateLayer(doc, id);
    if (result.id === null) {
      setError(`A design can have at most ${MAX_LAYERS} text layers.`);
      return;
    }
    setError(null);
    setHistory((current) => commit(current, result.doc));
    setSelectedId(result.id);
  };
  function removeLayer(id: string) {
    const nextSelection = selectionAfterDelete(doc, id);
    setHistory((current) => commit(current, deleteLayer(current.present, id)));
    setSelectedId(nextSelection);
  }

  // --- export ------------------------------------------------------------------------------

  const exportOptions = { format, scale, quality, jpegBackground, picture };
  const download = async () => {
    setBusy('export');
    setError(null);
    setStatus(null);
    try {
      const blob = await exportDocument(doc, exportOptions);
      const def = exportFormat(format);
      const fileName = exportFileName(doc, def.extension);
      downloadBlob(blob, fileName);
      setStatus(`Saved ${fileName} (${plan.width} × ${plan.height} px).`);
      toast.success('Picture saved');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The picture could not be created.');
    } finally {
      setBusy(null);
    }
  };
  const copy = async () => {
    setBusy('copy');
    setError(null);
    setStatus(null);
    try {
      const result = await copyImageToClipboard(exportDocument(doc, { ...exportOptions, format: 'png' }));
      if (result.ok) {
        setStatus('Copied the picture to the clipboard as a PNG.');
        toast.success('Copied to clipboard');
      } else {
        setError(result.message);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The picture could not be created.');
    } finally {
      setBusy(null);
    }
  };

  const loadLicences = async () => {
    if (licences) return;
    const entries = await Promise.all(
      FONT_CATALOG.filter((font) => font.bundled).map(async (font) => ({ id: font.id, text: (await LICENSE_LOADERS[font.id]?.()) ?? 'Licence text not found.' })),
    );
    setLicences(entries);
  };

  // --- derived values for the panels -------------------------------------------------------

  const fontOptions = FONT_CATALOG.map((font) => ({ value: font.id, label: `${font.label} · ${font.style}` }));
  const background = doc.background;
  const selectionBox = (() => {
    if (!layer) return null;
    const layout = scene.layouts.get(layer.id);
    if (!layout) return null;
    const bounds = layerBounds(layer, layout);
    return {
      left: ((scene.size.width / 2 + bounds.minX) / scene.size.width) * 100,
      top: ((scene.size.height / 2 + bounds.minY) / scene.size.height) * 100,
      width: ((bounds.maxX - bounds.minX) / scene.size.width) * 100,
      height: ((bounds.maxY - bounds.minY) / scene.size.height) * 100,
    };
  })();
  const checker = 'bg-[length:16px_16px] bg-[linear-gradient(45deg,#d4d4d8_25%,transparent_25%,transparent_75%,#d4d4d8_75%),linear-gradient(45deg,#d4d4d8_25%,#fff_25%,#fff_75%,#d4d4d8_75%)] [background-position:0_0,8px_8px]';

  const fillControls = (fill: Fill, onFill: (fill: Fill) => void, label: string) => (
    <div className="flex flex-col gap-3">
      <SelectOption
        label={`${label} type`}
        value={fill.kind}
        options={[
          { value: 'solid', label: 'Solid colour' },
          { value: 'gradient', label: 'Gradient' },
        ]}
        onValueChange={(kind) =>
          onFill(kind === 'solid' ? { kind: 'solid', color: fill.kind === 'solid' ? fill.color : fill.from } : { kind: 'gradient', from: fill.kind === 'gradient' ? fill.from : fill.color, to: fill.kind === 'gradient' ? fill.to : '#ec4899', angle: fill.kind === 'gradient' ? fill.angle : 90 })
        }
        triggerClassName="w-40"
      />
      {fill.kind === 'solid' ? (
        <ColorField label={`${label} colour`} value={fill.color} onChange={(color) => onFill({ kind: 'solid', color })} />
      ) : (
        <>
          <ColorField label={`${label} from`} value={fill.from} onChange={(from) => onFill({ ...fill, from })} />
          <ColorField label={`${label} to`} value={fill.to} onChange={(to) => onFill({ ...fill, to })} />
          <NumberField label={`${label} angle`} value={fill.angle} min={0} max={360} unit="°" onChange={(angle) => onFill({ ...fill, angle })} />
        </>
      )}
    </div>
  );

  const alignButtons: { value: Align; label: string; icon: typeof AlignLeft }[] = [
    { value: 'left', label: 'Align left', icon: AlignLeft },
    { value: 'center', label: 'Align centre', icon: AlignCenter },
    { value: 'right', label: 'Align right', icon: AlignRight },
  ];

  const layerPanel = layer ? (
    <div className="flex flex-col gap-3" onBlurCapture={endEditRun} onPointerUpCapture={endEditRun}>
      <Section title="Text">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tti-text" className="text-sm">
            Text (new lines and emoji work)
          </Label>
          <Textarea
            id="tti-text"
            value={layer.text}
            maxLength={MAX_TEXT_LENGTH}
            rows={3}
            onChange={(event) => editLayer({ text: event.target.value }, `text:${layer.id}`)}
            spellCheck={false}
          />
        </div>
        <SelectOption label="Font" value={layer.fontId} options={fontOptions} onValueChange={(fontId) => editLayer({ fontId }, null)} triggerClassName="w-full" />
        {fontDef(layer.fontId).weights.length > 1 && (
          <SelectOption
            label="Weight"
            value={String(layer.weight) as '400' | '700'}
            options={[
              { value: '400', label: 'Regular' },
              { value: '700', label: 'Bold' },
            ]}
            onValueChange={(weight) => editLayer({ weight: weight === '700' ? 700 : 400 })}
            triggerClassName="w-32"
          />
        )}
        <NumberField label="Size" value={layer.size} min={8} max={600} unit="px" onChange={(size) => editLayer({ size })} />
        <NumberField label="Letter spacing" value={layer.letterSpacing} min={-20} max={60} unit="px" onChange={(letterSpacing) => editLayer({ letterSpacing })} />
        <NumberField label="Line height" value={layer.lineHeight} min={0.6} max={3} step={0.05} onChange={(lineHeight) => editLayer({ lineHeight })} />
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Alignment</span>
          <div role="group" aria-label="Text alignment" className="flex gap-1">
            {alignButtons.map(({ value, label, icon: Icon }) => (
              <Button key={value} type="button" size="icon" variant={layer.align === value ? 'default' : 'outline'} aria-label={label} aria-pressed={layer.align === value} onClick={() => editLayer({ align: value })}>
                <Icon className="size-4" aria-hidden />
              </Button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="tti-wrap" className="text-sm">
            Wrap long lines
          </Label>
          <Switch id="tti-wrap" checked={layer.boxWidth !== null} onCheckedChange={(on) => editLayer({ boxWidth: on ? 600 : null })} />
        </div>
        {layer.boxWidth !== null && <NumberField label="Wrap width" value={layer.boxWidth} min={40} max={4000} unit="px" onChange={(boxWidth) => editLayer({ boxWidth })} />}
      </Section>

      <Section title="Colour">{fillControls(layer.fill, (fill) => editLayer({ fill }), 'Fill')}</Section>

      <Section title="Outline">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="tti-outline" className="text-sm">
            Outline
          </Label>
          <Switch id="tti-outline" checked={layer.outline.enabled} onCheckedChange={(enabled) => editLayer({ outline: { ...layer.outline, enabled } }, null)} />
        </div>
        {layer.outline.enabled && (
          <>
            <ColorField label="Outline colour" value={layer.outline.color} onChange={(color) => editLayer({ outline: { ...layer.outline, color } })} />
            <NumberField label="Outline width" value={layer.outline.width} min={0} max={60} unit="px" onChange={(width) => editLayer({ outline: { ...layer.outline, width } })} />
          </>
        )}
      </Section>

      <Section title="Shadow and glow">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="tti-shadow" className="text-sm">
            Shadow / glow
          </Label>
          <Switch id="tti-shadow" checked={layer.shadow.enabled} onCheckedChange={(enabled) => editLayer({ shadow: { ...layer.shadow, enabled } }, null)} />
        </div>
        {layer.shadow.enabled && (
          <>
            <ColorField label="Shadow colour" value={layer.shadow.color} onChange={(color) => editLayer({ shadow: { ...layer.shadow, color } })} />
            <NumberField label="Blur" value={layer.shadow.blur} min={0} max={120} unit="px" onChange={(blur) => editLayer({ shadow: { ...layer.shadow, blur } })} />
            <NumberField label="Offset X" value={layer.shadow.offsetX} min={-100} max={100} unit="px" onChange={(offsetX) => editLayer({ shadow: { ...layer.shadow, offsetX } })} />
            <NumberField label="Offset Y" value={layer.shadow.offsetY} min={-100} max={100} unit="px" onChange={(offsetY) => editLayer({ shadow: { ...layer.shadow, offsetY } })} />
          </>
        )}
      </Section>

      <Section title="Position">
        <NumberField label="Opacity" value={layer.opacity} min={0} max={100} unit="%" onChange={(opacity) => editLayer({ opacity })} />
        <NumberField label="Rotation" value={layer.rotation} min={-180} max={180} unit="°" onChange={(rotation) => editLayer({ rotation })} />
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tti-x" className="text-sm">
              X from centre
            </Label>
            <Input id="tti-x" type="number" value={Math.round(layer.x)} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && editLayer({ x: event.target.valueAsNumber })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tti-y" className="text-sm">
              Y from centre
            </Label>
            <Input id="tti-y" type="number" value={Math.round(layer.y)} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && editLayer({ y: event.target.valueAsNumber })} />
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => edit((current) => updateLayer(current, layer.id, { x: 0, y: 0 }))}>
          Centre this layer
        </Button>
      </Section>
    </div>
  ) : (
    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Select a layer on the canvas or in the list to edit its text and style, or add a new one.</p>
  );

  const setBackgroundKind = (kind: Background['kind']) => {
    if (kind === 'image') {
      setError('Choose a picture below to use it as the background.');
      return;
    }
    edit((current) => {
      const bg = current.background;
      if (kind === 'solid') return updateBackground(current, { kind: 'solid', color: bg.kind === 'solid' ? bg.color : '#ffffff' });
      if (kind === 'gradient') return updateBackground(current, { kind: 'gradient', from: bg.kind === 'gradient' ? bg.from : '#7c3aed', to: bg.kind === 'gradient' ? bg.to : '#ec4899', angle: bg.kind === 'gradient' ? bg.angle : 135 });
      return updateBackground(current, { kind: 'transparent' });
    });
  };

  const backgroundPanel = (
    <div className="flex flex-col gap-3" onBlurCapture={endEditRun} onPointerUpCapture={endEditRun}>
      <Section title="Background">
        <SelectOption
          label="Background"
          value={background.kind}
          options={[
            { value: 'solid', label: 'Solid colour' },
            { value: 'gradient', label: 'Gradient' },
            { value: 'transparent', label: 'Transparent' },
            { value: 'image', label: 'Picture' },
          ]}
          onValueChange={setBackgroundKind}
          triggerClassName="w-40"
        />
        {background.kind === 'solid' && <ColorField label="Colour" value={background.color} onChange={(color) => edit((current) => updateBackground(current, { kind: 'solid', color }), 'bg:color')} />}
        {background.kind === 'gradient' && (
          <>
            <ColorField label="From" value={background.from} onChange={(from) => edit((current) => updateBackground(current, { ...background, from }), 'bg:from')} />
            <ColorField label="To" value={background.to} onChange={(to) => edit((current) => updateBackground(current, { ...background, to }), 'bg:to')} />
            <NumberField label="Angle" value={background.angle} min={0} max={360} unit="°" onChange={(angle) => edit((current) => updateBackground(current, { ...background, angle }), 'bg:angle')} />
          </>
        )}
        {background.kind === 'transparent' && <p className="text-sm text-muted-foreground">The checkerboard is only in this preview. PNG and WebP keep the transparency; JPEG uses the colour chosen under Export.</p>}
        {background.kind === 'image' && (
          <>
            <SelectOption
              label="Picture fit"
              value={background.fit}
              options={[
                { value: 'cover', label: 'Fill (crop to cover)' },
                { value: 'contain', label: 'Fit (show all)' },
              ]}
              onValueChange={(fit) => edit((current) => updateBackground(current, { ...background, fit }))}
              triggerClassName="w-44"
            />
            <ColorField label="Colour behind picture" value={background.color} onChange={(color) => edit((current) => updateBackground(current, { ...background, color }), 'bg:behind')} />
            <Button type="button" variant="outline" size="sm" onClick={removePicture}>
              Remove picture
            </Button>
          </>
        )}
        <FileDropzone
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          maxSizeBytes={MAX_BG_IMAGE_BYTES}
          label={background.kind === 'image' ? 'Replace background picture' : 'Use a picture as background'}
          hint="Drop, choose or paste (Ctrl+V). It stays on your device."
          onFilesSelected={(files) => {
            const file = files[0];
            if (file) void loadPicture(file);
          }}
        />
      </Section>
      <Section title="Canvas">
        <SelectOption
          label="Size"
          value={doc.size.preset}
          options={SIZE_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))}
          onValueChange={(preset: SizePreset) => edit((current) => setSizePreset(current, preset))}
          triggerClassName="w-full"
        />
        {doc.size.preset === 'custom' && (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tti-w" className="text-sm">
                Width (px)
              </Label>
              <Input id="tti-w" type="number" min={64} max={8192} value={doc.size.width} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && edit((current) => setCustomSize(current, event.target.valueAsNumber, current.size.height), 'size:w')} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tti-h" className="text-sm">
                Height (px)
              </Label>
              <Input id="tti-h" type="number" min={64} max={8192} value={doc.size.height} onChange={(event) => Number.isFinite(event.target.valueAsNumber) && edit((current) => setCustomSize(current, current.size.width, event.target.valueAsNumber), 'size:h')} />
            </div>
          </div>
        )}
        <NumberField label="Padding" value={doc.padding} min={0} max={400} unit="px" onChange={(padding) => edit((current) => setPadding(current, padding), 'padding')} />
        <NumberField label="Corner radius" value={doc.radius} min={0} max={600} unit="px" onChange={(radius) => edit((current) => setRadius(current, radius), 'radius')} />
      </Section>
    </div>
  );

  const themesPanel = (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">One click restyles {layer ? 'the selected layer' : 'every layer'} and the background. Every setting stays editable, and Undo brings the old look back.</p>
      <div className="grid grid-cols-2 gap-2">
        {THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            onClick={() => edit((current) => applyTheme(current, theme.id, selected))}
            className="flex flex-col items-start gap-2 rounded-lg border p-2 text-left text-sm hover:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span className="flex h-12 w-full items-center justify-center rounded-md text-lg font-bold" style={{ background: theme.swatch.background, color: theme.swatch.color }} aria-hidden>
              Aa
            </span>
            {theme.name}
          </button>
        ))}
      </div>
    </div>
  );

  const exportPanel = (
    <div className="flex flex-col gap-3">
      <Section title="File">
        <SelectOption label="Format" value={format} options={EXPORT_FORMATS.map((item) => ({ value: item.id, label: item.label }))} onValueChange={setFormat} triggerClassName="w-32" />
        <SelectOption label="Scale" value={String(scale) as '1' | '2' | '3'} options={EXPORT_SCALES.map((item) => ({ value: String(item) as '1' | '2' | '3', label: `${item}×` }))} onValueChange={(value) => setScale(Number(value) as ExportScale)} triggerClassName="w-32" />
        {format !== 'png' && <NumberField label="Quality" value={Math.round(quality * 100)} min={50} max={100} unit="%" onChange={(value) => setQuality(value / 100)} />}
        {format === 'jpeg' && <ColorField label="Colour behind transparent areas" value={jpegBackground} onChange={setJpegBackground} />}
        <p className={cn('text-sm', plan.ok ? 'text-muted-foreground' : 'text-destructive')} role={plan.ok ? undefined : 'alert'}>
          {plan.ok ? `Output: ${plan.width} × ${plan.height} px.` : plan.message}
        </p>
      </Section>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void download()} disabled={busy !== null || !plan.ok || fontsLoading || fontError !== null}>
          {busy === 'export' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
          {busy === 'export' ? 'Exporting…' : `Download ${exportFormat(format).label}`}
        </Button>
        <Button type="button" variant="outline" onClick={() => void copy()} disabled={busy !== null || !plan.ok || fontsLoading || fontError !== null || !canCopyImage()}>
          {busy === 'copy' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          Copy PNG
        </Button>
      </div>
      {!canCopyImage() && <p className="text-sm text-muted-foreground">This browser cannot copy pictures to the clipboard. Use Download instead.</p>}
    </div>
  );

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={doUndo} disabled={!canUndo(history)} aria-label="Undo">
              <Undo2 className="size-4" aria-hidden /> Undo
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={doRedo} disabled={!canRedo(history)} aria-label="Redo">
              <Redo2 className="size-4" aria-hidden /> Redo
            </Button>
            <span className="text-xs text-muted-foreground">
              {scene.size.width} × {scene.size.height} px
              {fontsLoading && ' · loading fonts…'}
            </span>
          </div>

          <div className="overflow-auto rounded-lg border bg-muted/40 p-3">
            <div
              role="group"
              tabIndex={0}
              aria-label="Design canvas. Click a text layer to select it, drag to move it, or use the arrow keys (Shift for 10 pixels). Delete removes the layer."
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={onCanvasKey}
              onKeyUp={onCanvasKeyUp}
              className="relative mx-auto touch-none select-none rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
              style={{ width: previewWidth, maxWidth: '100%', aspectRatio: `${scene.size.width} / ${scene.size.height}` }}
            >
              <div className={cn('absolute inset-0', background.kind === 'transparent' && checker)} style={{ borderRadius: `${doc.radius * previewScale}px` }} aria-hidden />
              <canvas ref={canvasRef} role="img" aria-label={canvasLabel} className="relative block h-full w-full" />
              {selectionBox && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute border border-dashed border-sky-500"
                  style={{ left: `${selectionBox.left}%`, top: `${selectionBox.top}%`, width: `${selectionBox.width}%`, height: `${selectionBox.height}%` }}
                />
              )}
              {guides.x && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-fuchsia-500" />}
              {guides.y && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-fuchsia-500" />}
            </div>
          </div>

          <div aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
            {status}
          </div>
          {(error ?? fontError) && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {error ?? fontError}
            </p>
          )}

          <details
            className="rounded-lg border p-3 text-sm"
            onToggle={(event) => {
              if (event.currentTarget.open) void loadLicences();
            }}
          >
            <summary className="cursor-pointer font-medium">Font licences ({BUNDLED_FONT_COUNT} bundled fonts)</summary>
            <p className="mt-2 text-muted-foreground">These fonts ship with this site and load only when this tool is open. All are under the SIL Open Font License 1.1.</p>
            <div className="mt-2 flex max-h-72 flex-col gap-3 overflow-auto">
              {licences ? (
                licences.map((entry) => (
                  <div key={entry.id}>
                    <h4 className="font-medium">{fontDef(entry.id).label}</h4>
                    <pre className="whitespace-pre-wrap text-xs text-muted-foreground">{entry.text}</pre>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground">Loading licences…</p>
              )}
            </div>
          </details>
        </div>

        <aside className="flex min-w-0 flex-col gap-3" aria-label="Editor panels">
          <Section title={`Layers (${doc.layers.length}/${MAX_LAYERS})`}>
            <ul className="flex flex-col gap-1" aria-label="Text layers">
              {[...doc.layers].reverse().map((item) => (
                <li key={item.id} className={cn('flex items-center gap-1 rounded-md border p-1', item.id === selected && 'border-ring bg-accent')}>
                  <button type="button" className="min-w-0 flex-1 truncate rounded px-2 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-pressed={item.id === selected} onClick={() => setSelectedId(item.id)}>
                    {item.text.trim() === '' ? <span className="text-muted-foreground">(empty)</span> : item.text.split('\n')[0]}
                  </button>
                  <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={`${item.visible ? 'Hide' : 'Show'} layer ${item.text.split('\n')[0] ?? ''}`} onClick={() => edit((current) => setLayerVisible(current, item.id, !item.visible))}>
                    {item.visible ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Bring forward" onClick={() => edit((current) => moveLayer(current, item.id, 'up'))}>
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Send backward" onClick={() => edit((current) => moveLayer(current, item.id, 'down'))}>
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Duplicate layer" onClick={() => copyLayer(item.id)}>
                    <CopyPlus className="size-4" aria-hidden />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Delete layer" onClick={() => removeLayer(item.id)}>
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
            {doc.layers.length === 0 && <p className="text-sm text-muted-foreground">No text yet. Add a layer to start.</p>}
            <Button type="button" size="sm" onClick={addNewLayer}>
              <Plus className="size-4" aria-hidden /> Add text layer
            </Button>
          </Section>

          <Tabs defaultValue="text">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="text">Text</TabsTrigger>
              <TabsTrigger value="background">Canvas</TabsTrigger>
              <TabsTrigger value="themes">Themes</TabsTrigger>
              <TabsTrigger value="export">Export</TabsTrigger>
            </TabsList>
            <TabsContent value="text" className="mt-3">
              {layerPanel}
            </TabsContent>
            <TabsContent value="background" className="mt-3">
              {backgroundPanel}
            </TabsContent>
            <TabsContent value="themes" className="mt-3">
              {themesPanel}
            </TabsContent>
            <TabsContent value="export" className="mt-3">
              {exportPanel}
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </ToolPageShell>
  );
}
