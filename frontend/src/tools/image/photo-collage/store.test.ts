import { describe, expect, it, vi } from 'vitest';
import { commit, createHistory } from '@/lib/editor-history';
import { addPhotoLayer, createDocument, deleteLayers, editDocument, addPhotoToEditor, createEditor, undoEditor, usedPhotoIds, type Doc } from './logic';
import { createPictureStore, type NewPicture, type PictureStore } from './store';

function picture(overrides: Partial<NewPicture> = {}): NewPicture & { close: ReturnType<typeof vi.fn> } {
  const close = vi.fn();
  return { bitmap: { close, width: 100, height: 50 } as unknown as ImageBitmap, width: 100, height: 50, name: 'photo', hasAlpha: false, thumb: 'data:image/png;base64,', close, ...overrides };
}

function addTo(store: PictureStore, count: number) {
  return Array.from({ length: count }, () => {
    const item = picture();
    return { stored: store.add(item), close: item.close };
  });
}

describe('PictureStore', () => {
  it('gives pictures ids in order and finds them again', () => {
    const store = createPictureStore();
    const [first, second] = addTo(store, 2);
    expect(first?.stored.id).toBe('p1');
    expect(second?.stored.id).toBe('p2');
    expect(store.get('p2')).toBe(second?.stored);
    expect(store.get('p9')).toBeUndefined();
    expect(store.count()).toBe(2);
  });

  it('keeps what it was given', () => {
    const store = createPictureStore();
    const stored = store.add(picture({ name: 'beach', width: 640, height: 480, hasAlpha: true, thumb: 'data:x' }));
    expect(stored).toMatchObject({ id: 'p1', name: 'beach', width: 640, height: 480, hasAlpha: true, thumb: 'data:x' });
  });

  it('closes and forgets pictures nothing uses, and keeps the ones in use', () => {
    const store = createPictureStore();
    const items = addTo(store, 3);
    const released = store.retainOnly(new Set(['p2']));
    expect(released).toBe(2);
    expect(items.map((item) => item.close.mock.calls.length)).toEqual([1, 0, 1]);
    expect(store.get('p1')).toBeUndefined();
    expect(store.get('p2')).toBeDefined();
    expect(store.get('p3')).toBeUndefined();
    expect(store.count()).toBe(1);
  });

  it('closes a picture only once', () => {
    const store = createPictureStore();
    const [item] = addTo(store, 1);
    store.retainOnly(new Set());
    store.retainOnly(new Set());
    expect(item?.close).toHaveBeenCalledTimes(1);
  });

  it('never releases a picture newer than the editor has seen, because its edit may not be rendered yet', () => {
    const store = createPictureStore();
    const items = addTo(store, 4);
    // The renders so far know pictures up to p2; p3 and p4 were just added.
    expect(store.retainOnly(new Set(['p1']), 2)).toBe(1);
    expect(items.map((item) => item.close.mock.calls.length)).toEqual([0, 1, 0, 0]);
    expect(store.get('p3')).toBeDefined();
    // Once the editor has seen them and nothing uses them, they go.
    expect(store.retainOnly(new Set(['p1']), 4)).toBe(2);
    expect(store.count()).toBe(1);
  });

  it('does not mind used ids it does not hold', () => {
    const store = createPictureStore();
    addTo(store, 1);
    expect(store.retainOnly(new Set(['p1', 'p77']))).toBe(0);
  });

  it('closes everything on clear, and does not reuse ids afterwards', () => {
    const store = createPictureStore();
    const items = addTo(store, 2);
    store.clear();
    expect(items.map((item) => item.close.mock.calls.length)).toEqual([1, 1]);
    expect(store.count()).toBe(0);
    expect(store.add(picture()).id).toBe('p3');
  });

  it('survives a bitmap that throws when closed', () => {
    const store = createPictureStore();
    const bad = picture();
    bad.close.mockImplementation(() => {
      throw new Error('already closed');
    });
    store.add(bad);
    expect(() => store.retainOnly(new Set())).not.toThrow();
    expect(store.count()).toBe(0);
  });
});

describe('the store with the undo history', () => {
  function addPhoto(store: PictureStore, editor: ReturnType<typeof createEditor>, name: string) {
    const stored = store.add(picture({ name }));
    return addPhotoToEditor(editor, { photoId: stored.id, name, width: 100, height: 50 });
  }

  /** What the page does after every change: release what no layer, undo step or redo step uses. */
  const sync = (store: PictureStore, editor: ReturnType<typeof createEditor>) => store.retainOnly(usedPhotoIds(editor.history), editor.picturesSeen);

  it('keeps the picture of a deleted photo, so undo brings it back with its picture', () => {
    const store = createPictureStore();
    let editor = addPhoto(store, createEditor(), 'one');
    sync(store, editor);
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l1']));
    expect(sync(store, editor)).toBe(0);
    expect(store.get('p1')).toBeDefined();
    editor = undoEditor(editor);
    expect(sync(store, editor)).toBe(0);
    const layer = editor.history.present.layers[0];
    expect(layer ? store.get(layer.photoId)?.name : null).toBe('one');
  });

  it('releases a picture once its delete has left the history', () => {
    const store = createPictureStore();
    let editor = addPhoto(store, createEditor(), 'one');
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l1']));
    for (let step = 0; step < 105; step += 1) {
      const color = step % 2 === 0 ? '#111111' : '#222222';
      editor = editDocument(editor, (doc: Doc) => ({ ...doc, background: { kind: 'solid', color } }));
    }
    expect(sync(store, editor)).toBe(1);
    expect(store.count()).toBe(0);
  });

  it('does not release a picture added a moment ago whose edit has not been rendered yet', () => {
    const store = createPictureStore();
    const editor = addPhoto(store, createEditor(), 'one');
    // A render that started before the add (it knows nothing newer than p0) finishes its effect now.
    const stale = createEditor();
    expect(sync(store, stale)).toBe(0);
    expect(store.count()).toBe(1);
    // The render that includes the add sees it in use.
    expect(sync(store, editor)).toBe(0);
  });

  it('shares one picture between a layer and its duplicate', () => {
    const store = createPictureStore();
    const stored = store.add(picture());
    const withLayer = addPhotoLayer(createDocument(), { photoId: stored.id, name: 'a', width: 100, height: 50 }).doc;
    const history = commit(createHistory(withLayer), deleteLayers(withLayer, ['l1']));
    expect(usedPhotoIds(history).has(stored.id)).toBe(true);
  });
});
