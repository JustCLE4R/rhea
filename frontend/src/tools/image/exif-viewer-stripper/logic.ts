/**
 * Pure EXIF metadata normalizer, exposure/GPS formatter, and clean-filename builder.
 * No React, no DOM/Canvas APIs, never throws on user input.
 */

export type CleanExportMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface MetadataPair {
  key: string;
  value: string;
}

export interface GpsMetadata {
  latitude: number;
  longitude: number;
  altitudeMeters: number | null;
  decimalLabel: string;
  dmsLabel: string;
}

export interface NormalizedExifReport {
  hasAnyMetadata: boolean;
  hasGps: boolean;
  gps: GpsMetadata | null;
  camera: MetadataPair[];
  exposure: MetadataPair[];
  imageInfo: MetadataPair[];
  allTags: MetadataPair[];
}

function formatExifScalar(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  }
  if (value instanceof Uint8Array || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return null; // Skip opaque binary maker-note buffers
  }
  if (Array.isArray(value)) {
    if (value.length === 0 || value.length > 16) return null;
    const parts = value.map((item) => formatExifScalar(item)).filter((v): v is string => Boolean(v));
    return parts.length > 0 ? parts.join(', ') : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (typeof value === 'string') {
    const trimmed = value.replace(/\0+/g, '').trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

export function formatShutterSpeed(seconds: unknown): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds >= 1) return `${Number(seconds.toFixed(2))} s`;
  const denom = Math.round(1 / seconds);
  return `1/${denom} s`;
}

export function formatCoordinateDms(decimal: number, isLatitude: boolean): string {
  const hemi = isLatitude ? (decimal >= 0 ? 'N' : 'S') : decimal >= 0 ? 'E' : 'W';
  const abs = Math.abs(decimal);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = ((minFloat - min) * 60).toFixed(2);
  return `${deg}° ${min}' ${sec}" ${hemi}`;
}

function pushIfPresent(target: MetadataPair[], key: string, value: string | null) {
  if (value) {
    target.push({ key, value });
  }
}

/** Normalizes raw `exifr` output into structured summary sections + GPS alert data. */
export function normalizeExifMetadata(
  raw: Record<string, unknown> | null | undefined,
  naturalWidth: number,
  naturalHeight: number,
): NormalizedExifReport {
  const imageInfo: MetadataPair[] = [];
  if (naturalWidth > 0 && naturalHeight > 0) {
    imageInfo.push({ key: 'Pixel Dimensions', value: `${naturalWidth} × ${naturalHeight} px` });
  }

  if (!raw || typeof raw !== 'object') {
    return {
      hasAnyMetadata: false,
      hasGps: false,
      gps: null,
      camera: [],
      exposure: [],
      imageInfo,
      allTags: [],
    };
  }

  const camera: MetadataPair[] = [];
  pushIfPresent(camera, 'Camera Make', formatExifScalar(raw.Make));
  pushIfPresent(camera, 'Camera Model', formatExifScalar(raw.Model));
  pushIfPresent(camera, 'Lens', formatExifScalar(raw.LensModel ?? raw.Lens));
  pushIfPresent(camera, 'Software', formatExifScalar(raw.Software));
  pushIfPresent(camera, 'Artist / Author', formatExifScalar(raw.Artist ?? raw.Creator));
  pushIfPresent(camera, 'Copyright', formatExifScalar(raw.Copyright));

  const exposure: MetadataPair[] = [];
  pushIfPresent(
    exposure,
    'Captured At',
    formatExifScalar(raw.DateTimeOriginal ?? raw.CreateDate ?? raw.ModifyDate),
  );
  pushIfPresent(exposure, 'Shutter Speed', formatShutterSpeed(raw.ExposureTime));
  if (typeof raw.FNumber === 'number' && Number.isFinite(raw.FNumber)) {
    exposure.push({ key: 'Aperture', value: `f/${Number(raw.FNumber.toFixed(1))}` });
  }
  const iso = raw.ISO ?? raw.ISOSpeedRatings;
  const isoStr = formatExifScalar(iso);
  if (isoStr) {
    exposure.push({ key: 'ISO', value: `ISO ${isoStr}` });
  }
  if (typeof raw.FocalLength === 'number' && Number.isFinite(raw.FocalLength)) {
    exposure.push({ key: 'Focal Length', value: `${Number(raw.FocalLength.toFixed(1))} mm` });
  }
  pushIfPresent(exposure, 'Flash', formatExifScalar(raw.Flash));
  pushIfPresent(exposure, 'White Balance', formatExifScalar(raw.WhiteBalance));

  pushIfPresent(imageInfo, 'Orientation', formatExifScalar(raw.Orientation));
  pushIfPresent(imageInfo, 'Color Space', formatExifScalar(raw.ColorSpace));
  pushIfPresent(
    imageInfo,
    'DPI Resolution',
    raw.XResolution && raw.YResolution
      ? `${formatExifScalar(raw.XResolution)} × ${formatExifScalar(raw.YResolution)}`
      : null,
  );

  // GPS Coordinates
  let gps: GpsMetadata | null = null;
  const lat = typeof raw.latitude === 'number' && Number.isFinite(raw.latitude) ? raw.latitude : null;
  const lng = typeof raw.longitude === 'number' && Number.isFinite(raw.longitude) ? raw.longitude : null;
  if (lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    const alt =
      typeof raw.GPSAltitude === 'number' && Number.isFinite(raw.GPSAltitude)
        ? Number(raw.GPSAltitude.toFixed(1))
        : null;
    gps = {
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
      altitudeMeters: alt,
      decimalLabel: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      dmsLabel: `${formatCoordinateDms(lat, true)}, ${formatCoordinateDms(lng, false)}`,
    };
  }

  const allTags: MetadataPair[] = [];
  for (const key of Object.keys(raw).sort((a, b) => a.localeCompare(b))) {
    const formatted = formatExifScalar(raw[key]);
    if (formatted) {
      allTags.push({ key, value: formatted });
    }
  }

  return {
    hasAnyMetadata: allTags.length > 0,
    hasGps: gps !== null,
    gps,
    camera,
    exposure,
    imageInfo,
    allTags,
  };
}

export function buildCleanFilename(originalName: string, mime: CleanExportMime): string {
  const base = originalName.trim().replace(/\.[^.]+$/, '') || 'photo';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  return `${base}-clean.${ext}`;
}
