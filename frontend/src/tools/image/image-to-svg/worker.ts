/// Web Worker that runs imagetracerjs off the main thread (terminated by the UI on timeout/cancel).
import ImageTracer from 'imagetracerjs';
import { finalizeSvg } from './logic';

export interface TraceRequest {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
  options: Record<string, number | boolean>;
}

export type TraceResponse = { id: number; svg: string; error: null } | { id: number; svg: null; error: string };

self.onmessage = (event: MessageEvent<TraceRequest>) => {
  const { id, width, height, buffer, options } = event.data;
  try {
    const svg = ImageTracer.imagedataToSVG({ width, height, data: new Uint8ClampedArray(buffer) }, options);
    const response: TraceResponse = { id, svg: finalizeSvg(svg), error: null };
    self.postMessage(response);
  } catch (error) {
    const response: TraceResponse = { id, svg: null, error: error instanceof Error ? error.message : 'Tracing failed.' };
    self.postMessage(response);
  }
};
