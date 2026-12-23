// Photo Collage: the picture store. Decoded photos live here, outside the undo history (as D50 does for a
// background picture), so an edit never copies a picture and undoing a delete brings the photo back.
// Duplicating a layer shares its picture. A picture is released (its bitmap closed) only when nothing can
// use it any more: no layer, no undo step and no redo step (D72, D73).
import { pictureId, pictureNumber } from './logic';

export interface StoredPicture {
  id: string;
  /** The photo at its working size, upright (the EXIF orientation is already applied). */
  bitmap: ImageBitmap;
  width: number;
  height: number;
  /** The file name without its extension. */
  name: string;
  /** Whether any pixel is not fully opaque. */
  hasAlpha: boolean;
  /** A small picture (a data URL) for the layer list. */
  thumb: string;
}

export type NewPicture = Omit<StoredPicture, 'id'>;

export interface PictureStore {
  /** Keeps a picture and gives it the next id. */
  add: (picture: NewPicture) => StoredPicture;
  get: (id: string) => StoredPicture | undefined;
  /**
   * Closes and forgets every picture that is not in `used`, except those newer than `upTo` (they may belong
   * to an edit that has not been rendered yet). Returns how many it released.
   */
  retainOnly: (used: ReadonlySet<string>, upTo?: number) => number;
  /** Closes everything. Ids are not reused afterwards. */
  clear: () => void;
  count: () => number;
}

function release(picture: StoredPicture): void {
  try {
    picture.bitmap.close();
  } catch {
    // Already closed: nothing to free.
  }
}

export function createPictureStore(): PictureStore {
  const pictures = new Map<string, StoredPicture>();
  let counter = 0;
  return {
    add(picture) {
      counter += 1;
      const stored: StoredPicture = { ...picture, id: pictureId(counter) };
      pictures.set(stored.id, stored);
      return stored;
    },
    get: (id) => pictures.get(id),
    retainOnly(used, upTo = Number.POSITIVE_INFINITY) {
      let released = 0;
      for (const [id, picture] of pictures) {
        if (used.has(id) || pictureNumber(id) > upTo) continue;
        release(picture);
        pictures.delete(id);
        released += 1;
      }
      return released;
    },
    clear() {
      for (const picture of pictures.values()) release(picture);
      pictures.clear();
    },
    count: () => pictures.size,
  };
}
