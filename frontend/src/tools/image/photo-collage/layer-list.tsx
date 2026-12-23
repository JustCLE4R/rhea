// Photo Collage: the layer list. It is the way to pick, show, hide and lock a photo without a pointer on the
// canvas, and the only way to pick one that is hidden or locked (D72).
import { Eye, EyeOff, Image as ImageIcon, Lock, LockOpen } from 'lucide-react';
import type { MouseEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CHECKER } from './fields';
import { toggleSelection, type Doc, type PhotoLayer } from './logic';
import type { PictureStore } from './store';

export interface LayerListProps {
  doc: Doc;
  selection: string[];
  store: PictureStore;
  onSelect: (ids: string[]) => void;
  /** Hide, show, lock or unlock one photo. */
  onToggle: (id: string, field: 'hidden' | 'locked') => void;
}

function Thumbnail({ layer, store }: { layer: PhotoLayer; store: PictureStore }) {
  const thumb = store.get(layer.photoId)?.thumb ?? '';
  return (
    <span aria-hidden className={cn('flex size-9 shrink-0 items-center justify-center overflow-hidden rounded border bg-background', CHECKER)}>
      {thumb ? <img src={thumb} alt="" className="size-full object-contain" draggable={false} /> : <ImageIcon className="size-4 text-muted-foreground" />}
    </span>
  );
}

export function LayerList({ doc, selection, store, onSelect, onToggle }: LayerListProps) {
  const pick = (event: MouseEvent, id: string) => {
    if (event.shiftKey || event.ctrlKey || event.metaKey) onSelect(toggleSelection(selection, id));
    else onSelect([id]);
  };
  if (doc.layers.length === 0) return <p className="text-sm text-muted-foreground">No photos yet. Add some to start.</p>;
  return (
    <ul className="flex max-h-72 flex-col gap-1 overflow-auto" aria-label="Photos, top of the stack first">
      {[...doc.layers].reverse().map((layer) => {
        const selected = selection.includes(layer.id);
        return (
          <li key={layer.id} className={cn('flex items-center gap-1 rounded-md border p-1', selected && 'border-ring bg-accent', layer.hidden && 'opacity-60')}>
            <button
              type="button"
              aria-pressed={selected}
              aria-label={`${layer.name}${layer.hidden ? ', hidden' : ''}${layer.locked ? ', locked' : ''}`}
              onClick={(event) => pick(event, layer.id)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Thumbnail layer={layer} store={store} />
              <span className="min-w-0 flex-1 truncate">{layer.name}</span>
            </button>
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`${layer.hidden ? 'Show' : 'Hide'} ${layer.name}`} aria-pressed={layer.hidden} onClick={() => onToggle(layer.id, 'hidden')}>
              {layer.hidden ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </Button>
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`} aria-pressed={layer.locked} onClick={() => onToggle(layer.id, 'locked')}>
              {layer.locked ? <Lock className="size-4" aria-hidden /> : <LockOpen className="size-4" aria-hidden />}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
