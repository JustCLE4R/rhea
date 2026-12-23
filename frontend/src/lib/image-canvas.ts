// The browser side of the canvas editors (Text to Image, Photo Collage; D51, D72): canvas to picture
// file, the clipboard, and reading and decoding an image file. Kept apart from the pure modules
// (image-export.ts, image-input.ts) so a tool's logic.ts never imports the DOM.
import { exportFormat, type ExportFormat } from './image-export';
import { imageFileProblem, sniffImageSize, type ImageFileRules } from './image-input';

/** How many bytes of a file are read to recognise it and read its size. */
export const IMAGE_HEAD_BYTES = 65536;

/** The first bytes of a file, enough for `sniffImageKind` and `sniffImageSize`. */
export async function readImageHead(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, IMAGE_HEAD_BYTES).arrayBuffer());
}

/** Checks the header first (type, size and pixel caps), then decodes. Throws an Error with a plain message. */
export async function decodeImageFile(file: File, rules: ImageFileRules): Promise<ImageBitmap> {
  const head = await readImageHead(file);
  const problem = imageFileProblem(file, sniffImageSize(head), rules);
  if (problem) throw new Error(problem);
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} could not be decoded. It may be damaged.`);
  }
}

/**
 * Encodes a canvas as a picture file and releases the canvas. Throws an Error with a plain message when
 * the browser returns nothing or silently falls back to another format (it cannot save WebP, say).
 */
export async function encodeCanvas(canvas: HTMLCanvasElement, formatId: ExportFormat, quality: number): Promise<Blob> {
  const format = exportFormat(formatId);
  const clamped = Math.min(1, Math.max(0.5, quality));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format.mime, clamped));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('The browser could not create the picture. Try a lower scale.');
  if (blob.type !== format.mime) throw new Error(`This browser cannot save ${format.label} files. Pick PNG or JPEG instead.`);
  return blob;
}

export function canCopyImage(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.clipboard?.write === 'function' && typeof ClipboardItem !== 'undefined';
}

/** Writes a PNG to the clipboard. The blob is passed as a promise, which Safari requires. */
export async function copyImageToClipboard(blob: Promise<Blob>): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!canCopyImage()) return { ok: false, message: 'This browser cannot copy pictures to the clipboard. Download the PNG instead.' };
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return { ok: true };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    return { ok: false, message: name === 'NotAllowedError' ? 'The browser did not allow copying. Click the page once and try again, or download the PNG.' : 'Copying the picture failed. Download the PNG instead.' };
  }
}
