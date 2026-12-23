// Photo Collage: the side panels. Every setting here is a plain control, so the whole editor works
// without a pointer on the canvas (D72): sizes and positions are numbers, arranging is buttons.
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowUp,
  CaretsToAxisDashedHorizontal,
  CaretsToAxisDashedVertical,
  ChevronsDown,
  ChevronsUp,
  Copy,
  CopyPlus,
  Crop,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useId } from 'react';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { EXPORT_FORMATS, EXPORT_SCALES, exportFormat, planExport, type ExportFormat, type ExportScale } from '@/lib/image-export';
import { cn } from '@/lib/utils';
import { ColorField, LabeledNumber, NumberField, Section } from './fields';
import type { AlignEdge, DistributeAxis } from './geometry';
import {
  MAX_COORDINATE,
  MAX_FRAME,
  MIN_FRAME,
  SIZE_PRESETS,
  alignLayers,
  colorStrength,
  distributeLayers,
  fillCanvas,
  findLayer,
  fitEverything,
  flipLayer,
  replaceLayer,
  resetLayerCrop,
  resizeLayer,
  sanitizeLayer,
  setCustomSize,
  setLayerAspect,
  setSizePreset,
  stackLayers,
  swapOrientation,
  updateBackground,
  updateLayer,
  updateLayers,
  withColorStrength,
  type Background,
  type Doc,
  type LayerPatch,
  type PhotoLayer,
  type SizePreset,
  type StackDirection,
} from './logic';
import type { Zoom } from './stage';

export interface PanelActions {
  /** Applies a change as one edit; edits with the same key in a row are one undo step. */
  edit: (change: (doc: Doc) => Doc, key?: string | null) => void;
  endRun: () => void;
  remove: (ids: string[]) => void;
  duplicate: (ids: string[]) => void;
  openCrop: (id: string) => void;
}

function IconButton({ label, icon: Icon, onClick, disabled, pressed }: { label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
  return (
    <Button type="button" size="icon" variant="outline" className="size-8" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon className="size-4" aria-hidden />
    </Button>
  );
}

function SwitchRow({ label, checked, onCheckedChange }: { label: string; checked: boolean; onCheckedChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The selected photo
// ---------------------------------------------------------------------------------------------

function SinglePhoto({ layer, actions }: { layer: PhotoLayer; actions: PanelActions }) {
  const id = layer.id;
  /** Changes this photo as it is when the edit is applied, as one undo step per `key` run. */
  const editLayer = (change: (current: PhotoLayer) => PhotoLayer, key: string) =>
    actions.edit((doc) => {
      const current = findLayer(doc, id);
      return current ? replaceLayer(doc, change(current)) : doc;
    }, `${key}:${id}`);
  const patch = (changes: LayerPatch, key: string) => actions.edit((doc) => updateLayer(doc, id, changes), `${key}:${id}`);
  const wholePhoto = layer.crop.x === 0 && layer.crop.y === 0 && layer.crop.width === layer.source.width && layer.crop.height === layer.source.height;
  const maxRadius = Math.max(1, Math.floor(Math.min(layer.width, layer.height) / 2));

  return (
    <>
      <Section title="Size and position">
        <div className="grid grid-cols-2 gap-3">
          <LabeledNumber label="Width" unit="px" value={layer.width} min={MIN_FRAME} max={MAX_FRAME} onChange={(width) => editLayer((current) => resizeLayer(current, { width }), 'size')} />
          <LabeledNumber label="Height" unit="px" value={layer.height} min={MIN_FRAME} max={MAX_FRAME} onChange={(height) => editLayer((current) => resizeLayer(current, { height }), 'size')} />
          <LabeledNumber label="X from centre" unit="px" value={layer.x} min={-MAX_COORDINATE} max={MAX_COORDINATE} onChange={(x) => patch({ x }, 'x')} />
          <LabeledNumber label="Y from centre" unit="px" value={layer.y} min={-MAX_COORDINATE} max={MAX_COORDINATE} onChange={(y) => patch({ y }, 'y')} />
        </div>
        <p className="text-xs text-muted-foreground">The photo keeps its shape: the width and height change together. To change its shape, crop it.</p>
        <NumberField label="Rotation" value={layer.rotation} min={-180} max={180} unit="°" onChange={(rotation) => patch({ rotation }, 'rotation')} />
        <div className="flex flex-wrap gap-2">
          {/* Each picture shows the flip its label names: a vertical dashed line with a caret each side is the left-right mirror (lucide's FlipHorizontal2 alias draws the other one, troubleshooting #21c). */}
          <IconButton label="Flip horizontally" icon={CaretsToAxisDashedVertical} pressed={layer.flipX} onClick={() => editLayer((current) => flipLayer(current, 'horizontal'), 'flip-x')} />
          <IconButton label="Flip vertically" icon={CaretsToAxisDashedHorizontal} pressed={layer.flipY} onClick={() => editLayer((current) => flipLayer(current, 'vertical'), 'flip-y')} />
          <Button type="button" variant="outline" size="sm" onClick={() => actions.edit((doc) => fillCanvas(doc, id), null)}>
            <Maximize2 className="size-4" aria-hidden /> Fill canvas
          </Button>
        </div>
      </Section>

      <Section title="Crop">
        <p className="text-sm text-muted-foreground">
          Showing {Math.round(layer.crop.width)} × {Math.round(layer.crop.height)} px of the photo’s {layer.source.width} × {layer.source.height} px.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => actions.openCrop(id)}>
            <Crop className="size-4" aria-hidden /> Crop photo…
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={wholePhoto} onClick={() => editLayer(resetLayerCrop, 'crop')}>
            Show the whole photo
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">On the canvas, drag a side handle to trim that side, or double-click the photo to open the crop view.</p>
      </Section>

      <Section title="Shape and style">
        <SelectOption
          label="Shape"
          value={layer.shape}
          options={[
            { value: 'rectangle', label: 'Rectangle' },
            { value: 'rounded', label: 'Rounded corners' },
            { value: 'ellipse', label: 'Oval' },
          ]}
          onValueChange={(shape) => patch({ shape }, 'shape')}
          triggerClassName="w-44"
        />
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => editLayer((current) => sanitizeLayer(setLayerAspect(current, '1:1'), { shape: 'ellipse' }), 'circle')}>
            Make it a circle
          </Button>
        </div>
        {layer.shape === 'rounded' && <NumberField label="Corner radius" value={Math.min(layer.radius, maxRadius)} min={0} max={maxRadius} unit="px" onChange={(radius) => patch({ radius }, 'radius')} />}
        <NumberField label="Border width" value={layer.border.width} min={0} max={200} unit="px" onChange={(width) => patch({ border: { ...layer.border, width } }, 'border')} />
        {layer.border.width > 0 && <ColorField label="Border colour" value={layer.border.color} onChange={(color) => patch({ border: { ...layer.border, color } }, 'border-colour')} />}
        <NumberField label="Opacity" value={layer.opacity} min={0} max={100} unit="%" onChange={(opacity) => patch({ opacity }, 'opacity')} />
      </Section>

      <Section title="Shadow">
        <SwitchRow label="Shadow" checked={layer.shadow.enabled} onCheckedChange={(enabled) => patch({ shadow: { ...layer.shadow, enabled } }, 'shadow-on')} />
        {layer.shadow.enabled && (
          <>
            <ColorField label="Shadow colour" value={layer.shadow.color} onChange={(color) => patch({ shadow: { ...layer.shadow, color } }, 'shadow-colour')} />
            <NumberField
              label="Shadow strength"
              value={colorStrength(layer.shadow.color)}
              min={0}
              max={100}
              unit="%"
              onChange={(strength) => patch({ shadow: { ...layer.shadow, color: withColorStrength(layer.shadow.color, strength) } }, 'shadow-strength')}
            />
            <NumberField label="Blur" value={layer.shadow.blur} min={0} max={300} unit="px" onChange={(blur) => patch({ shadow: { ...layer.shadow, blur } }, 'shadow-blur')} />
            <NumberField label="Offset X" value={layer.shadow.offsetX} min={-200} max={200} unit="px" onChange={(offsetX) => patch({ shadow: { ...layer.shadow, offsetX } }, 'shadow-x')} />
            <NumberField label="Offset Y" value={layer.shadow.offsetY} min={-200} max={200} unit="px" onChange={(offsetY) => patch({ shadow: { ...layer.shadow, offsetY } }, 'shadow-y')} />
          </>
        )}
      </Section>
    </>
  );
}

function ArrangeSection({ layers, actions }: { layers: PhotoLayer[]; actions: PanelActions }) {
  const ids = layers.map((layer) => layer.id);
  const movable = layers.filter((layer) => !layer.locked).length;
  const allHidden = layers.every((layer) => layer.hidden);
  const allLocked = layers.every((layer) => layer.locked);
  const align = (edge: AlignEdge) => actions.edit((doc) => alignLayers(doc, ids, edge), null);
  const distribute = (axis: DistributeAxis) => actions.edit((doc) => distributeLayers(doc, ids, axis), null);
  const stack = (direction: StackDirection) => actions.edit((doc) => stackLayers(doc, ids, direction), null);
  const aligns: { edge: AlignEdge; label: string; icon: LucideIcon }[] = [
    { edge: 'left', label: 'Align left edges', icon: AlignStartVertical },
    { edge: 'centre', label: 'Align centres horizontally', icon: AlignCenterVertical },
    { edge: 'right', label: 'Align right edges', icon: AlignEndVertical },
    { edge: 'top', label: 'Align top edges', icon: AlignStartHorizontal },
    { edge: 'middle', label: 'Align centres vertically', icon: AlignCenterHorizontal },
    { edge: 'bottom', label: 'Align bottom edges', icon: AlignEndHorizontal },
  ];
  return (
    <Section title={ids.length === 1 ? 'Arrange' : `Arrange ${ids.length} photos`}>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-muted-foreground" id="align-label">
          Align {ids.length === 1 ? 'to the canvas' : 'to the selection'}
        </span>
        <div role="group" aria-labelledby="align-label" className="flex flex-wrap gap-1.5">
          {aligns.map((item) => (
            <IconButton key={item.edge} label={item.label} icon={item.icon} disabled={movable === 0} onClick={() => align(item.edge)} />
          ))}
        </div>
      </div>
      {ids.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground" id="distribute-label">
            Space evenly (three or more)
          </span>
          <div role="group" aria-labelledby="distribute-label" className="flex gap-1.5">
            <IconButton label="Space evenly across" icon={AlignHorizontalDistributeCenter} disabled={movable < 3} onClick={() => distribute('horizontal')} />
            <IconButton label="Space evenly down" icon={AlignVerticalDistributeCenter} disabled={movable < 3} onClick={() => distribute('vertical')} />
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-sm text-muted-foreground" id="stack-label">
          Stacking order
        </span>
        <div role="group" aria-labelledby="stack-label" className="flex gap-1.5">
          <IconButton label="Bring forward" icon={ArrowUp} onClick={() => stack('forward')} />
          <IconButton label="Send backward" icon={ArrowDown} onClick={() => stack('backward')} />
          <IconButton label="Bring to front" icon={ChevronsUp} onClick={() => stack('front')} />
          <IconButton label="Send to back" icon={ChevronsDown} onClick={() => stack('back')} />
        </div>
      </div>
      <div role="group" aria-label="Photo actions" className="flex flex-wrap gap-1.5">
        <IconButton label={ids.length === 1 ? 'Duplicate photo' : 'Duplicate photos'} icon={CopyPlus} onClick={() => actions.duplicate(ids)} />
        <IconButton label={allHidden ? 'Show' : 'Hide'} icon={allHidden ? EyeOff : Eye} pressed={allHidden} onClick={() => actions.edit((doc) => updateLayers(doc, ids, { hidden: !allHidden }), null)} />
        <IconButton label={allLocked ? 'Unlock' : 'Lock'} icon={allLocked ? Lock : LockOpen} pressed={allLocked} onClick={() => actions.edit((doc) => updateLayers(doc, ids, { locked: !allLocked }), null)} />
        <IconButton label={ids.length === 1 ? 'Delete photo' : 'Delete photos'} icon={Trash2} onClick={() => actions.remove(ids)} />
      </div>
    </Section>
  );
}

export function PhotoPanel({ doc, selection, actions }: { doc: Doc; selection: string[]; actions: PanelActions }) {
  const layers = doc.layers.filter((layer) => selection.includes(layer.id));
  const first = layers[0];
  if (!first) {
    return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Select a photo on the canvas or in the list to edit it. Drag over empty canvas to select several.</p>;
  }
  return (
    <div className="flex flex-col gap-3" onBlurCapture={actions.endRun} onPointerUpCapture={actions.endRun}>
      {layers.length === 1 ? <SinglePhoto key={first.id} layer={first} actions={actions} /> : <p className="text-sm text-muted-foreground">{layers.length} photos selected. Pick one photo to change its size, crop or style; the buttons below work on all of them.</p>}
      <ArrangeSection layers={layers} actions={actions} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The canvas
// ---------------------------------------------------------------------------------------------

const ZOOM_OPTIONS: { value: 'fit' | '0.5' | '1' | '1.5' | '2'; label: string }[] = [
  { value: 'fit', label: 'Fit to width' },
  { value: '0.5', label: '50%' },
  { value: '1', label: '100%' },
  { value: '1.5', label: '150%' },
  { value: '2', label: '200%' },
];

export interface CanvasPanelProps {
  doc: Doc;
  zoom: Zoom;
  snap: boolean;
  actions: PanelActions;
  onZoom: (zoom: Zoom) => void;
  onSnap: (snap: boolean) => void;
}

export function CanvasPanel({ doc, zoom, snap, actions, onZoom, onSnap }: CanvasPanelProps) {
  const background = doc.background;
  const setBackgroundKind = (kind: Background['kind']) =>
    actions.edit((current) => {
      const bg = current.background;
      if (kind === 'solid') return updateBackground(current, { kind: 'solid', color: bg.kind === 'solid' ? bg.color : '#ffffff' });
      if (kind === 'gradient') return updateBackground(current, { kind: 'gradient', from: bg.kind === 'gradient' ? bg.from : '#fde68a', to: bg.kind === 'gradient' ? bg.to : '#f9a8d4', angle: bg.kind === 'gradient' ? bg.angle : 135 });
      return updateBackground(current, { kind: 'transparent' });
    }, null);
  return (
    <div className="flex flex-col gap-3" onBlurCapture={actions.endRun} onPointerUpCapture={actions.endRun}>
      <Section title="Canvas size">
        <SelectOption
          label="Size"
          value={doc.size.preset}
          options={SIZE_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))}
          onValueChange={(preset: SizePreset) => actions.edit((current) => setSizePreset(current, preset), null)}
          triggerClassName="w-full"
        />
        <div className="grid grid-cols-2 gap-3">
          <LabeledNumber label="Width" unit="px" value={doc.size.width} min={64} max={8192} onChange={(width) => actions.edit((current) => setCustomSize(current, width, current.size.height), 'size:w')} />
          <LabeledNumber label="Height" unit="px" value={doc.size.height} min={64} max={8192} onChange={(height) => actions.edit((current) => setCustomSize(current, current.size.width, height), 'size:h')} />
        </div>
        <div>
          <Button type="button" variant="outline" size="sm" disabled={doc.size.width === doc.size.height} onClick={() => actions.edit(swapOrientation, null)}>
            Swap width and height
          </Button>
        </div>
      </Section>

      <Section title="Background">
        <SelectOption
          label="Background"
          value={background.kind}
          options={[
            { value: 'solid', label: 'Solid colour' },
            { value: 'gradient', label: 'Gradient' },
            { value: 'transparent', label: 'Transparent' },
          ]}
          onValueChange={setBackgroundKind}
          triggerClassName="w-40"
        />
        {background.kind === 'solid' && <ColorField label="Colour" value={background.color} onChange={(color) => actions.edit((current) => updateBackground(current, { kind: 'solid', color }), 'bg:color')} />}
        {background.kind === 'gradient' && (
          <>
            <ColorField label="From" value={background.from} onChange={(from) => actions.edit((current) => updateBackground(current, { ...background, from }), 'bg:from')} />
            <ColorField label="To" value={background.to} onChange={(to) => actions.edit((current) => updateBackground(current, { ...background, to }), 'bg:to')} />
            <NumberField label="Angle" value={background.angle} min={0} max={360} unit="°" onChange={(angle) => actions.edit((current) => updateBackground(current, { ...background, angle }), 'bg:angle')} />
          </>
        )}
        {background.kind === 'transparent' && <p className="text-sm text-muted-foreground">The checkerboard is only in this preview. PNG and WebP keep the transparency; JPEG uses the colour chosen under Export.</p>}
      </Section>

      <Section title="Arrange everything">
        <div>
          <Button type="button" variant="outline" size="sm" disabled={doc.layers.every((layer) => layer.hidden)} onClick={() => actions.edit(fitEverything, null)}>
            Fit everything
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Scales and moves all photos together so the whole collage fits inside the canvas. Borders, rounded corners and shadows scale with it.</p>
      </Section>

      <Section title="View">
        <SelectOption
          label="Zoom"
          value={zoom === 'fit' ? 'fit' : (String(zoom) as '0.5' | '1' | '1.5' | '2')}
          options={ZOOM_OPTIONS}
          onValueChange={(value) => onZoom(value === 'fit' ? 'fit' : (Number(value) as Zoom))}
          triggerClassName="w-36"
        />
        <SwitchRow label="Snap to guides" checked={snap} onCheckedChange={onSnap} />
        <p className="text-xs text-muted-foreground">Moving and resizing both snap to the canvas edges and centre and to the other photos. Hold Alt to drag freely.</p>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

export interface ExportPanelProps {
  doc: Doc;
  format: ExportFormat;
  scale: ExportScale;
  quality: number;
  jpegBackground: string;
  busy: 'export' | 'copy' | null;
  canCopy: boolean;
  onFormat: (format: ExportFormat) => void;
  onScale: (scale: ExportScale) => void;
  onQuality: (quality: number) => void;
  onJpegBackground: (color: string) => void;
  onDownload: () => void;
  onCopy: () => void;
}

export function ExportPanel({ doc, format, scale, quality, jpegBackground, busy, canCopy, onFormat, onScale, onQuality, onJpegBackground, onDownload, onCopy }: ExportPanelProps) {
  const plan = planExport(doc.size.width, doc.size.height, scale);
  const visible = doc.layers.filter((layer) => !layer.hidden).length;
  const blocked = busy !== null || !plan.ok || visible === 0;
  return (
    <div className="flex flex-col gap-3">
      <Section title="File">
        <SelectOption label="Format" value={format} options={EXPORT_FORMATS.map((item) => ({ value: item.id, label: item.label }))} onValueChange={onFormat} triggerClassName="w-32" />
        <SelectOption label="Scale" value={String(scale) as '1' | '2' | '3'} options={EXPORT_SCALES.map((item) => ({ value: String(item) as '1' | '2' | '3', label: `${item}×` }))} onValueChange={(value) => onScale(Number(value) as ExportScale)} triggerClassName="w-32" />
        {format !== 'png' && <NumberField label="Quality" value={Math.round(quality * 100)} min={50} max={100} unit="%" onChange={(value) => onQuality(value / 100)} />}
        {format === 'jpeg' && <ColorField label="Colour behind transparent areas" value={jpegBackground} onChange={onJpegBackground} />}
        <p className={cn('text-sm', plan.ok ? 'text-muted-foreground' : 'text-destructive')} role={plan.ok ? undefined : 'alert'}>
          {plan.ok ? `Output: ${plan.width} × ${plan.height} px.` : plan.message}
        </p>
        {visible === 0 && <p className="text-sm text-muted-foreground">Add a photo, or show a hidden one, to export.</p>}
      </Section>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onDownload} disabled={blocked}>
          {busy === 'export' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
          {busy === 'export' ? 'Exporting…' : `Download ${exportFormat(format).label}`}
        </Button>
        <Button type="button" variant="outline" onClick={onCopy} disabled={blocked || !canCopy}>
          {busy === 'copy' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          Copy PNG
        </Button>
      </div>
      {!canCopy && <p className="text-sm text-muted-foreground">This browser cannot copy pictures to the clipboard. Use Download instead.</p>}
      <p className="text-xs text-muted-foreground">The picture is made from the canvas alone, so it carries no camera model, date or location from your photos.</p>
    </div>
  );
}
