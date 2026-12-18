/**
 * MP3 export with LAME (a pure JavaScript port, no WebAssembly). The encoder is imported only
 * when this runs, so it lives in its own chunk and costs nothing until someone picks MP3.
 * Licence: LGPL-3.0, shipped unmodified as the separate package @breezystack/lamejs.
 */
import type { Mp3Encoder as Mp3EncoderType } from '@breezystack/lamejs';
import { floatToInt16 } from './logic';

export { MP3_NOTICE } from './mp3-notice';

const BLOCK = 1152;
/** Blocks encoded before handing the thread back to the page. */
const BLOCKS_PER_TURN = 24;

export interface Mp3Options {
  channels: readonly Float32Array[];
  sampleRate: number;
  kbps: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  yieldToUi?: () => Promise<void>;
}

export type Mp3Outcome =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; cancelled: boolean; error: string | null };

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function toInt16(source: Float32Array, from: number, to: number): Int16Array {
  const out = new Int16Array(to - from);
  for (let i = from; i < to; i++) out[i - from] = floatToInt16(source[i] ?? 0);
  return out;
}

export async function encodeMp3(options: Mp3Options): Promise<Mp3Outcome> {
  const { channels, sampleRate, kbps, signal } = options;
  const yieldToUi = options.yieldToUi ?? defaultYield;
  if (channels.length < 1 || channels.length > 2) {
    return { ok: false, cancelled: false, error: 'MP3 export supports mono and stereo audio.' };
  }
  const total = channels[0]?.length ?? 0;
  if (total === 0) return { ok: false, cancelled: false, error: 'There is no audio to encode.' };
  if (signal?.aborted) return { ok: false, cancelled: true, error: null };

  let Encoder: typeof Mp3EncoderType;
  try {
    Encoder = (await import('@breezystack/lamejs')).Mp3Encoder;
  } catch {
    return { ok: false, cancelled: false, error: 'The MP3 encoder could not be loaded.' };
  }
  if (signal?.aborted) return { ok: false, cancelled: true, error: null };

  const encoder = new Encoder(channels.length, sampleRate, kbps);
  const parts: Uint8Array[] = [];
  let size = 0;
  const left = channels[0] as Float32Array;
  const right = channels[1];

  try {
    for (let pos = 0, blocks = 0; pos < total; pos += BLOCK, blocks++) {
      const end = Math.min(total, pos + BLOCK);
      const l = toInt16(left, pos, end);
      const chunk = right ? encoder.encodeBuffer(l, toInt16(right, pos, end)) : encoder.encodeBuffer(l);
      if (chunk.length > 0) {
        parts.push(chunk);
        size += chunk.length;
      }
      if (blocks % BLOCKS_PER_TURN === BLOCKS_PER_TURN - 1) {
        options.onProgress?.(end / total);
        await yieldToUi();
        if (signal?.aborted) return { ok: false, cancelled: true, error: null };
      }
    }
    const tail = encoder.flush();
    if (tail.length > 0) {
      parts.push(tail);
      size += tail.length;
    }
  } catch {
    return { ok: false, cancelled: false, error: 'The MP3 encoder stopped with an error.' };
  }

  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  options.onProgress?.(1);
  return { ok: true, bytes };
}
