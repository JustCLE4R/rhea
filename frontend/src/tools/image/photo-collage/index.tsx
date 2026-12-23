import { ImagePlus, Loader2, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { toast } from 'sonner';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob } from '@/lib/download';
import { canRedo, canUndo } from '@/lib/editor-history';
import { canCopyImage, copyImageToClipboard } from '@/lib/image-canvas';
import { exportFormat, planExport, type ExportFormat, type ExportScale } from '@/lib/image-export';
import { cn } from '@/lib/utils';
import { exportCollage } from './canvas';
import { CropView } from './crop-view';
import { Section } from './fields';
import { LayerList } from './layer-list';
import {
  MAX_PHOTOS,
  addPhotoToEditor,
  createEditor,
  deleteLayers,
  duplicateLayers,
  editDocument,
  endEditRun,
  exportFileName,
  findLayer,
  normalizeSelection,
  redoEditor,
  selectionAfterDelete,
  summariseImport,
  undoEditor,
  updateLayer,
  usedPhotoIds,
  type Doc,
  type EditorState,
  type ImportOutcome,
} from './logic';
import { toolMeta } from './meta';
import { CanvasPanel, ExportPanel, PhotoPanel, type PanelActions } from './panels';
import { loadPhoto } from './photos';
import { Stage, type Zoom } from './stage';
import { createPictureStore } from './store';

/** Waits for the browser to paint (or 50 ms, in a tab that is not being painted), so the page stays alive while photos are added. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 50);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function isTextTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files');
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export default function PhotoCollageTool() {
  const [editor, setEditor] = useState<EditorState>(() => createEditor());
  const [store] = useState(createPictureStore);
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [snap, setSnap] = useState(true);
  const [cropId, setCropId] = useState<string | null>(null);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scale, setScale] = useState<ExportScale>(2);
  const [quality, setQuality] = useState(0.92);
  const [jpegBackground, setJpegBackground] = useState('#ffffff');
  const [busy, setBusy] = useState<'export' | 'copy' | null>(null);
  const [adding, setAdding] = useState<{ done: number; total: number } | null>(null);
  const [status, setStatus] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);

  const latest = useRef(editor);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const epoch = useRef(0);
  const alive = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);

  const doc = editor.history.present;
  const selection = editor.selection;
  const cropLayer = cropId ? findLayer(doc, cropId) : null;
  const plan = planExport(doc.size.width, doc.size.height, scale);

  useEffect(() => {
    latest.current = editor;
  });

  // Pictures live in the store, outside the undo history. A picture is released only when no photo, undo
  // step or redo step uses it, and never one newer than the editor has seen (D73).
  useEffect(() => {
    store.retainOnly(usedPhotoIds(editor.history), editor.picturesSeen);
  }, [store, editor.history, editor.picturesSeen]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      store.clear();
    };
  }, [store]);

  // --- editing -------------------------------------------------------------------------------

  // The status line describes the last thing that happened, so the next edit clears it.
  const edit = (change: (current: Doc) => Doc, key: string | null = null) => {
    setStatus('');
    setEditor((current) => editDocument(current, change, key));
  };
  const endRun = () => setEditor(endEditRun);
  const select = (ids: string[]) =>
    setEditor((current) => {
      const next = normalizeSelection(current.history.present, ids);
      return sameIds(next, current.selection) ? current : { ...current, selection: next };
    });

  const remove = (ids: string[]) => {
    const targets = doc.layers.filter((layer) => ids.includes(layer.id));
    const doomed = targets.filter((layer) => !layer.locked).map((layer) => layer.id);
    if (doomed.length === 0) {
      if (targets.length > 0) setStatus('Locked photos are not deleted. Unlock them first.');
      return;
    }
    setEditor((current) => {
      const present = current.history.present;
      const next = editDocument(current, (d) => deleteLayers(d, doomed));
      return { ...next, selection: selectionAfterDelete(present, doomed) };
    });
    const skipped = targets.length - doomed.length;
    setStatus(`Deleted ${doomed.length} ${doomed.length === 1 ? 'photo' : 'photos'}${skipped > 0 ? `; ${skipped} locked ${skipped === 1 ? 'photo was' : 'photos were'} kept` : ''}. Undo brings ${doomed.length === 1 ? 'it' : 'them'} back.`);
  };

  const duplicate = (ids: string[]) => {
    const result = duplicateLayers(doc, ids);
    if (result.ids.length === 0) {
      setStatus(`A collage holds at most ${MAX_PHOTOS} photos.`);
      return;
    }
    setEditor((current) => {
      const copies = duplicateLayers(current.history.present, ids);
      if (copies.ids.length === 0) return current;
      return { ...editDocument(current, () => copies.doc), selection: copies.ids };
    });
    setStatus(`Duplicated ${result.ids.length} ${result.ids.length === 1 ? 'photo' : 'photos'}.`);
  };

  const toggle = (id: string, field: 'hidden' | 'locked') =>
    edit((current) => {
      const layer = findLayer(current, id);
      if (!layer) return current;
      return updateLayer(current, id, field === 'hidden' ? { hidden: !layer.hidden } : { locked: !layer.locked });
    });

  const doUndo = () => {
    setStatus('');
    setEditor(undoEditor);
  };
  const doRedo = () => {
    setStatus('');
    setEditor(redoEditor);
  };

  const actions: PanelActions = { edit, endRun, remove, duplicate, openCrop: setCropId };

  // --- adding photos ---------------------------------------------------------------------------

  async function runImport(files: File[]) {
    const mine = epoch.current;
    const outcome: ImportOutcome = { added: 0, skipped: [] };
    // Photos already on the canvas plus the ones this import has added: the newest editor may not be rendered yet.
    const baseline = latest.current.history.present.layers.length;
    setProblems([]);
    setStatus('');
    for (const [index, file] of files.entries()) {
      if (!alive.current || epoch.current !== mine) return;
      setAdding({ done: index, total: files.length });
      if (baseline + outcome.added >= MAX_PHOTOS) {
        outcome.skipped.push({ name: file.name, reason: 'over-cap', message: `A collage holds at most ${MAX_PHOTOS} photos.` });
        continue;
      }
      const result = await loadPhoto(file);
      if (!result.ok) {
        outcome.skipped.push(result.skip);
        continue;
      }
      if (!alive.current || epoch.current !== mine) {
        result.picture.bitmap.close();
        return;
      }
      // The picture and the edit that uses it go in during the same turn, so no render sees one without the other.
      const picture = store.add(result.picture);
      const info = { photoId: picture.id, name: picture.name, width: picture.width, height: picture.height };
      setEditor((current) => addPhotoToEditor(current, info));
      outcome.added += 1;
      await nextFrame();
    }
    if (!alive.current || epoch.current !== mine) return;
    setAdding(null);
    const summary = summariseImport(outcome);
    setStatus(summary.status);
    setProblems(summary.problems);
  }

  const importFiles = (files: File[]) => {
    if (files.length === 0) return;
    queue.current = queue.current.then(() => runImport(files)).catch(() => setAdding(null));
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    importFiles(Array.from(event.target.files ?? []));
    // Allow choosing the same files again.
    event.target.value = '';
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    // Always claim the drag, so a drop never opens the file in this tab and loses the collage.
    event.preventDefault();
    setDragging(cropLayer === null);
  };
  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    if (cropLayer) {
      setStatus('Finish cropping first, then add photos.');
      return;
    }
    importFiles(Array.from(event.dataTransfer.files));
  };

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    if (cropLayer || isTextTarget(event.target)) return;
    const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'));
    if (files.length === 0) return;
    event.preventDefault();
    importFiles(files);
  });
  useEffect(() => {
    const handler = (event: ClipboardEvent) => onPaste(event);
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, []);

  // --- shortcuts -------------------------------------------------------------------------------

  const onShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (cropLayer || isTextTarget(event.target) || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      doUndo();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      doRedo();
    } else if (key === 'd' && selection.length > 0) {
      event.preventDefault();
      duplicate(selection);
    } else if (key === 'a' && doc.layers.length > 0) {
      event.preventDefault();
      select(doc.layers.map((layer) => layer.id));
    }
  });
  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => onShortcut(event);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // --- crop ------------------------------------------------------------------------------------

  // Done changes the crop and the frame's width and nothing else, so whatever else happened to the photo
  // while the view was open (it is blocked today) is never overwritten by an older copy (D73).
  const applyCrop = (draft: NonNullable<typeof cropLayer>) => {
    edit((current) => updateLayer(current, draft.id, { crop: draft.crop, width: draft.width }), `crop:${draft.id}`);
    endRun();
    setCropId(null);
    setStatus('Crop applied.');
  };

  // Keyboard users come back to the canvas where they left it, after Done or Cancel.
  const cropping = cropLayer !== null;
  const wasCropping = useRef(false);
  const stageHost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wasCropping.current && !cropping) stageHost.current?.querySelector<HTMLElement>('[role="group"][tabindex="0"]')?.focus({ preventScroll: true });
    wasCropping.current = cropping;
  }, [cropping]);

  // --- export ----------------------------------------------------------------------------------

  const download = async () => {
    setBusy('export');
    setProblems([]);
    setStatus('');
    try {
      const blob = await exportCollage(doc, store, { format, scale, quality, jpegBackground });
      const fileName = exportFileName(exportFormat(format).extension);
      downloadBlob(blob, fileName);
      setStatus(`Saved ${fileName} (${plan.width} × ${plan.height} px).`);
      toast.success('Picture saved');
    } catch (problem) {
      setProblems([problem instanceof Error ? problem.message : 'The picture could not be created.']);
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    setBusy('copy');
    setProblems([]);
    setStatus('');
    const pending = exportCollage(doc, store, { format: 'png', scale, quality, jpegBackground });
    try {
      const result = await copyImageToClipboard(pending);
      if (result.ok) {
        setStatus('Copied the picture to the clipboard as a PNG.');
        toast.success('Copied to clipboard');
      } else {
        // The clipboard hides why a picture failed; the export itself knows.
        try {
          await pending;
          setProblems([result.message]);
        } catch (problem) {
          setProblems([problem instanceof Error ? problem.message : result.message]);
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    epoch.current += 1;
    setEditor(createEditor());
    store.clear();
    setZoom('fit');
    setSnap(true);
    setCropId(null);
    setFormat('png');
    setScale(2);
    setQuality(0.92);
    setJpegBackground('#ffffff');
    setAdding(null);
    setStatus('');
    setProblems([]);
  };

  // --- the page --------------------------------------------------------------------------------

  const importing = adding !== null;
  const emptyState =
    doc.layers.length === 0 && !importing ? (
      <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-lg border bg-background/95 p-5 text-center shadow-sm">
        <ImagePlus className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">Add photos to start</p>
        <p className="text-xs text-muted-foreground">Choose several at once, drop them here, or paste them (Ctrl+V). They stay on your device.</p>
        <Button type="button" size="sm" onClick={() => inputRef.current?.click()}>
          <ImagePlus className="size-4" aria-hidden /> Add photos
        </Button>
      </div>
    ) : null;

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div className={cn('grid gap-6 rounded-lg lg:grid-cols-[minmax(0,1fr)_22rem]', dragging && 'ring-[3px] ring-ring/60 ring-offset-4 ring-offset-background')} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => inputRef.current?.click()} disabled={importing || doc.layers.length >= MAX_PHOTOS}>
              {importing ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ImagePlus className="size-4" aria-hidden />}
              Add photos
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={doUndo} disabled={cropping || !canUndo(editor.history)} aria-label="Undo">
              <Undo2 className="size-4" aria-hidden /> Undo
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={doRedo} disabled={cropping || !canRedo(editor.history)} aria-label="Redo">
              <Redo2 className="size-4" aria-hidden /> Redo
            </Button>
            <span className="text-xs text-muted-foreground">
              {doc.size.width} × {doc.size.height} px · {doc.layers.length} of {MAX_PHOTOS} photos
              {adding && ` · adding photo ${Math.min(adding.done + 1, adding.total)} of ${adding.total}…`}
            </span>
            <input ref={inputRef} type="file" multiple accept="image/*,.heic,.heif,.avif" aria-label="Choose photos to add" tabIndex={-1} className="sr-only" onChange={onPick} />
          </div>

          <div ref={stageHost} className="flex min-w-0 flex-col">
            {cropLayer ? (
              <CropView key={cropLayer.id} layer={cropLayer} picture={store.get(cropLayer.photoId)} onApply={applyCrop} onCancel={() => setCropId(null)} />
            ) : (
              <Stage doc={doc} selection={selection} store={store} zoom={zoom} snap={snap} emptyState={emptyState} onSelect={select} onEdit={edit} onEndRun={endRun} onDelete={() => remove(selection)} onOpenCrop={setCropId} />
            )}
          </div>

          <div role="status" aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
            {status}
          </div>
          {problems.length > 0 && (
            <ul role="alert" className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          {editor.cleared > 0 && <p className="text-xs text-muted-foreground">Older undo steps were cleared to keep memory in check.</p>}
        </div>

        <aside inert={cropping} className={cn('flex min-w-0 flex-col gap-3 transition-opacity', cropping && 'opacity-60')} aria-label="Editor panels">
          <Section title={`Photos (${doc.layers.length}/${MAX_PHOTOS})`}>
            <LayerList doc={doc} selection={selection} store={store} onSelect={select} onToggle={toggle} />
            <p className="text-xs text-muted-foreground">Large photos are shrunk to 2560 px on their long side when added, so many photos fit in memory. Exports use that size.</p>
          </Section>

          <Tabs defaultValue="photo">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="photo">Photo</TabsTrigger>
              <TabsTrigger value="canvas">Canvas</TabsTrigger>
              <TabsTrigger value="export">Export</TabsTrigger>
            </TabsList>
            <TabsContent value="photo" className="mt-3">
              <PhotoPanel doc={doc} selection={selection} actions={actions} />
            </TabsContent>
            <TabsContent value="canvas" className="mt-3">
              <CanvasPanel doc={doc} zoom={zoom} snap={snap} actions={actions} onZoom={setZoom} onSnap={setSnap} />
            </TabsContent>
            <TabsContent value="export" className="mt-3">
              <ExportPanel
                doc={doc}
                format={format}
                scale={scale}
                quality={quality}
                jpegBackground={jpegBackground}
                busy={busy}
                canCopy={canCopyImage()}
                onFormat={setFormat}
                onScale={setScale}
                onQuality={setQuality}
                onJpegBackground={setJpegBackground}
                onDownload={() => void download()}
                onCopy={() => void copy()}
              />
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </ToolPageShell>
  );
}
