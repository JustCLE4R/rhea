// Photo Collage: opening one photo file (the browser side of an import; the rules are in logic.ts).
// The header is checked before anything is decoded, the picture is decoded upright (the camera's rotation
// applied), shrunk once to its working size, and the original is dropped: the collage never holds more
// than the working-size copy (D72, D73).
import { readImageHead } from '@/lib/image-canvas';
import type { ImageKind } from '@/lib/image-input';
import { classifyPhotoFile, decodeProblem, photoNameFromFile, pictureSizeProblem, workingSize, type ImportSkip } from './logic';
import type { NewPicture } from './store';

export type PhotoResult = { ok: true; picture: NewPicture } | { ok: false; skip: ImportSkip };

/** The long side of a layer-list thumbnail, in pixels (shown at about a third of this, so it stays sharp on dense screens). */
const THUMB_SIDE = 128;
/** A thumbnail pixel with alpha below this counts as transparent. */
const OPAQUE_ALPHA = 250;

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw pictures.');
  return { canvas, context };
}

/** Decodes a file as a bitmap that is upright: a phone photo's rotation is applied, so what the user sees is what the layer holds. */
async function decodeUpright(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // A browser that does not know the option throws a TypeError; a file it cannot open throws here again below.
    return createImageBitmap(file);
  }
}

/** One high-quality shrink to `size`. The caller closes `source`. */
async function shrink(source: ImageBitmap, size: { width: number; height: number }): Promise<ImageBitmap> {
  const { canvas, context } = makeCanvas(size.width, size.height);
  try {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, size.width, size.height);
    return await createImageBitmap(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** A small picture for the layer list (a data URL) and whether the photo has see-through pixels. */
function makeThumbnail(bitmap: ImageBitmap, kind: ImageKind): { thumb: string; hasAlpha: boolean } {
  const fallback = { thumb: '', hasAlpha: kind !== 'jpeg' };
  try {
    const factor = Math.min(1, THUMB_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * factor));
    const height = Math.max(1, Math.round(bitmap.height * factor));
    const { canvas, context } = makeCanvas(width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    let hasAlpha = false;
    if (kind !== 'jpeg') {
      const pixels = context.getImageData(0, 0, width, height).data;
      for (let at = 3; at < pixels.length; at += 4) {
        if ((pixels[at] ?? 255) < OPAQUE_ALPHA) {
          hasAlpha = true;
          break;
        }
      }
    }
    const thumb = canvas.toDataURL(hasAlpha ? 'image/png' : 'image/jpeg', 0.8);
    canvas.width = 0;
    canvas.height = 0;
    return { thumb, hasAlpha };
  } catch {
    // A missing thumbnail must not stop a photo from being added.
    return fallback;
  }
}

function skipped(file: File, reason: ImportSkip['reason'], message: string): PhotoResult {
  return { ok: false, skip: { name: file.name, reason, message } };
}

/**
 * Opens one photo: checks what it is and how big from its header, decodes it upright, keeps it once at its
 * working size and makes its thumbnail. Never throws: a file that cannot be used comes back with a plain
 * message for the user.
 */
export async function loadPhoto(file: File): Promise<PhotoResult> {
  let head: Uint8Array;
  try {
    head = await readImageHead(file);
  } catch {
    return skipped(file, 'rejected', `${file.name} could not be read.`);
  }
  const verdict = classifyPhotoFile(file, head);
  if (!verdict.ok) return skipped(file, verdict.reason, verdict.message);

  let decoded: ImageBitmap;
  try {
    decoded = await decodeUpright(file);
  } catch {
    return skipped(file, 'decode', decodeProblem(verdict.kind, file.name));
  }

  // A HEIC's size is only known now; every other kind was checked from the header.
  const problem = pictureSizeProblem(file.name, decoded.width, decoded.height);
  if (problem) {
    decoded.close();
    return skipped(file, 'rejected', problem);
  }

  let bitmap = decoded;
  const target = workingSize(decoded.width, decoded.height);
  if (target.scaled) {
    try {
      bitmap = await shrink(decoded, target);
    } catch {
      decoded.close();
      return skipped(file, 'decode', `${file.name} could not be resized. The browser may be out of memory; try fewer or smaller photos.`);
    }
    decoded.close();
  }

  const { thumb, hasAlpha } = makeThumbnail(bitmap, verdict.kind);
  return { ok: true, picture: { bitmap, width: bitmap.width, height: bitmap.height, name: photoNameFromFile(file.name), hasAlpha, thumb } };
}
