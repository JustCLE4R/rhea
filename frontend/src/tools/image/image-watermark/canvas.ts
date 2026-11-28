import {
  computeSingleWatermarkCenter,
  computeTiledWatermarkCenters,
  type WatermarkOptions,
} from './logic';

export interface LoadedImageAsset {
  image: HTMLImageElement;
  width: number;
  height: number;
}

export async function decodeImageFile(file: File): Promise<LoadedImageAsset> {
  const isSvg = file.type.toLowerCase().includes('svg') || file.name.toLowerCase().endsWith('.svg');
  const blob = isSvg ? new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' }) : file;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Select a valid image file.`));
      element.src = url;
    });
    const width = img.naturalWidth || img.width || 512;
    const height = img.naturalHeight || img.height || 512;
    return { image: img, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function renderWatermarkedBlob(
  base: LoadedImageAsset,
  logo: LoadedImageAsset | null,
  options: WatermarkOptions,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = base.width;
  canvas.height = base.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (options.outputMime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, base.width, base.height);
  }

  ctx.drawImage(base.image, 0, 0, base.width, base.height);

  const refSide = Math.min(base.width, base.height);
  const rad = (options.rotationDeg * Math.PI) / 180;
  const alpha = Math.min(1, Math.max(0.05, options.opacity / 100));

  ctx.save();
  ctx.globalAlpha = alpha;

  if (options.dropShadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.max(2, Math.round(refSide * 0.006));
    ctx.shadowOffsetX = Math.max(1, Math.round(refSide * 0.002));
    ctx.shadowOffsetY = Math.max(1, Math.round(refSide * 0.002));
  }

  if (options.mode === 'logo' && logo) {
    const targetLogoW = Math.max(16, (options.sizePercent / 100) * base.width * 2.2);
    const aspect = logo.height / Math.max(1, logo.width);
    const targetLogoH = Math.max(16, targetLogoW * aspect);

    const centers =
      options.position === 'tiled'
        ? computeTiledWatermarkCenters(
            base.width,
            base.height,
            targetLogoW,
            targetLogoH,
            options.tileSpacing,
          )
        : [
            computeSingleWatermarkCenter(
              base.width,
              base.height,
              targetLogoW,
              targetLogoH,
              options.position,
              options.marginPercent,
            ),
          ];

    for (const pt of centers) {
      ctx.save();
      ctx.translate(pt.centerX, pt.centerY);
      ctx.rotate(rad);
      ctx.drawImage(
        logo.image,
        -targetLogoW / 2,
        -targetLogoH / 2,
        targetLogoW,
        targetLogoH,
      );
      ctx.restore();
    }
  } else {
    const label = options.text.trim() || '© Watermark';
    const fontPx = Math.max(12, Math.round((options.sizePercent / 100) * refSide));
    ctx.font = `600 ${fontPx}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = options.color || '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const measured = ctx.measureText(label);
    const itemW = Math.max(fontPx, measured.width);
    const itemH = fontPx * 1.2;

    const centers =
      options.position === 'tiled'
        ? computeTiledWatermarkCenters(
            base.width,
            base.height,
            itemW,
            itemH,
            options.tileSpacing,
          )
        : [
            computeSingleWatermarkCenter(
              base.width,
              base.height,
              itemW,
              itemH,
              options.position,
              options.marginPercent,
            ),
          ];

    for (const pt of centers) {
      ctx.save();
      ctx.translate(pt.centerX, pt.centerY);
      ctx.rotate(rad);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  ctx.restore();

  const quality = Math.min(1, Math.max(0.1, options.quality / 100));
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export watermarked image.'));
      },
      options.outputMime,
      options.outputMime === 'image/png' ? undefined : quality,
    );
  });
}
