// Minimal types for imagetracerjs (Unlicense), which ships no declarations.
declare module 'imagetracerjs' {
  export interface ImageDataLike {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }
  export type TracerOptions = Record<string, number | boolean | string>;
  interface ImageTracer {
    imagedataToSVG(imageData: ImageDataLike, options?: TracerOptions | string): string;
    optionpresets: Record<string, TracerOptions>;
  }
  const tracer: ImageTracer;
  export default tracer;
}
