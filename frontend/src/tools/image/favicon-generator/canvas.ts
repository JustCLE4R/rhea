import JSZip from 'jszip';
import {
  FAVICON_PNG_SPECS,
  buildSiteWebmanifest,
  encodePngFramesToIco,
  type FaviconGeneratorOptions,
} from './logic';

export interface GeneratedIconAsset {
  fileName: string;
  size: number;
  purposeLabel: string;
  blob: Blob;
  bytes: Uint8Array;
}

export interface FaviconBundleOutput {
  icons: GeneratedIconAsset[];
  icoBlob: Blob;
  zipBlob: Blob;
  manifestJson: string;
}

export async function loadLogoImage(file: File): Promise<HTMLImageElement> {
  const isSvg = file.type.toLowerCase().includes('svg') || file.name.toLowerCase().endsWith('.svg');
  const blob = isSvg ? new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' }) : file;
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Use a valid PNG, SVG, WebP, or JPEG logo.`));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  radius: number,
) {
  const r = Math.min(size / 2, Math.max(0, radius));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + size, y, x + size, y + size, r);
  ctx.arcTo(x + size, y + size, x, y + size, r);
  ctx.arcTo(x, y + size, x, y, r);
  ctx.arcTo(x, y, x + size, y, r);
  ctx.closePath();
}

async function renderIconSizePng(
  logo: HTMLImageElement,
  size: number,
  options: FaviconGeneratorOptions,
): Promise<{ blob: Blob; bytes: Uint8Array }> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const radiusPx = (Math.min(50, Math.max(0, options.borderRadiusPercent)) / 100) * size;
  if (radiusPx > 0) {
    drawRoundedRectPath(ctx, 0, 0, size, radiusPx);
    ctx.clip();
  }

  if (!options.transparentBackground) {
    ctx.fillStyle = options.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, size, size);
  }

  const padFraction = Math.min(35, Math.max(0, options.paddingPercent)) / 100;
  const padPx = size * padFraction;
  const available = Math.max(1, size - padPx * 2);

  const srcW = logo.naturalWidth || logo.width || 512;
  const srcH = logo.naturalHeight || logo.height || 512;
  const scale = Math.min(available / srcW, available / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const drawX = (size - drawW) / 2;
  const drawY = (size - drawH) / 2;

  ctx.drawImage(logo, drawX, drawY, drawW, drawH);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((res) => {
      if (res) resolve(res);
      else reject(new Error(`Failed to render ${size}×${size} PNG.`));
    }, 'image/png');
  });

  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { blob, bytes };
}

export async function generateFaviconBundle(
  logo: HTMLImageElement,
  options: FaviconGeneratorOptions,
): Promise<FaviconBundleOutput> {
  const icons: GeneratedIconAsset[] = [];

  for (const spec of FAVICON_PNG_SPECS) {
    const { blob, bytes } = await renderIconSizePng(logo, spec.size, options);
    icons.push({
      fileName: spec.fileName,
      size: spec.size,
      purposeLabel: spec.purposeLabel,
      blob,
      bytes,
    });
  }

  const icoFrames = icons
    .filter((icon) => icon.size === 16 || icon.size === 32)
    .map((icon) => ({
      width: icon.size,
      height: icon.size,
      pngBytes: icon.bytes,
    }));

  const icoEncoded = encodePngFramesToIco(icoFrames);
  if (icoEncoded.error || !icoEncoded.bytes) {
    throw new Error(icoEncoded.error ?? 'Failed to build favicon.ico');
  }
  const icoBlob = new Blob([icoEncoded.bytes], { type: 'image/x-icon' });
  const manifestJson = buildSiteWebmanifest(options);

  const zip = new JSZip();
  zip.file('favicon.ico', icoEncoded.bytes);
  for (const icon of icons) {
    zip.file(icon.fileName, icon.bytes);
  }
  zip.file('site.webmanifest', manifestJson);

  const zipBlob = await zip.generateAsync({ type: 'blob' });

  return {
    icons,
    icoBlob,
    zipBlob,
    manifestJson,
  };
}
