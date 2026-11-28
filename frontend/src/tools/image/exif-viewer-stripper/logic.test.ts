import { describe, expect, it } from 'vitest';
import {
  buildCleanFilename,
  formatCoordinateDms,
  formatShutterSpeed,
  normalizeExifMetadata,
} from './logic';

describe('exif-viewer-stripper logic', () => {
  it('normalizes camera, exposure, and GPS coordinates and skips binary buffers', () => {
    const report = normalizeExifMetadata(
      {
        Make: 'Sony',
        Model: 'ILCE-7M4',
        LensModel: 'FE 35mm F1.4 GM',
        ExposureTime: 0.004,
        FNumber: 2.8,
        ISO: 400,
        FocalLength: 35,
        latitude: 37.7749,
        longitude: -122.4194,
        GPSAltitude: 15.4,
        MakerNote: new Uint8Array([1, 2, 3, 4]),
      },
      7008,
      4672,
    );

    expect(report.hasAnyMetadata).toBe(true);
    expect(report.hasGps).toBe(true);
    expect(report.gps?.decimalLabel).toBe('37.774900, -122.419400');
    expect(report.gps?.dmsLabel).toContain('N');
    expect(report.gps?.dmsLabel).toContain('W');
    expect(report.exposure.find((e) => e.key === 'Shutter Speed')?.value).toBe('1/250 s');
    expect(report.exposure.find((e) => e.key === 'Aperture')?.value).toBe('f/2.8');
    expect(report.allTags.some((t) => t.key === 'MakerNote')).toBe(false);
  });

  it('handles missing/empty metadata cleanly without false GPS alerts', () => {
    const empty = normalizeExifMetadata(null, 800, 600);
    expect(empty.hasAnyMetadata).toBe(false);
    expect(empty.hasGps).toBe(false);
    expect(empty.gps).toBeNull();
    expect(empty.imageInfo[0]?.value).toBe('800 × 600 px');
  });

  it('formats shutter speeds, DMS coordinates, and clean filenames', () => {
    expect(formatShutterSpeed(2.5)).toBe('2.5 s');
    expect(formatShutterSpeed(0)).toBeNull();
    expect(formatCoordinateDms(-33.8688, true)).toContain('S');
    expect(buildCleanFilename('IMG_2048.JPG', 'image/jpeg')).toBe('IMG_2048-clean.jpg');
  });
});
