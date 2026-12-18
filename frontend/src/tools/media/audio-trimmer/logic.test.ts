import { describe, expect, it } from 'vitest';
import {
  MAX_DECODED_BYTES,
  MAX_DURATION_SECONDS,
  MAX_FADE_SECONDS,
  MAX_FILE_BYTES,
  MIN_SELECTION_SECONDS,
  checkAudioFile,
  checkDecoded,
  clampFades,
  clampSelection,
  cutWithFades,
  decodedBytes,
  encodeWav,
  estimateMp3Bytes,
  exportFileName,
  fadeGain,
  floatToInt16,
  formatTime,
  moveHandle,
  parseTime,
  sampleRange,
  wavByteLength,
  wavDurationFromHeader,
  waveformPeaks,
} from './logic';

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

describe('input caps', () => {
  it('accepts supported formats by extension or MIME type', () => {
    for (const name of ['a.mp3', 'B.WAV', 'c.ogg', 'd.oga', 'e.m4a']) {
      expect(checkAudioFile(name, 1000)).toBeNull();
    }
    expect(checkAudioFile('noext', 1000, 'audio/mpeg')).toBeNull();
    expect(checkAudioFile('x.bin', 1000, 'audio/x-m4a')).toBeNull();
  });

  it('refuses empty, oversized and other files with plain messages', () => {
    expect(checkAudioFile('a.mp3', 0)).toMatch(/empty/);
    expect(checkAudioFile('a.mp3', MAX_FILE_BYTES + 1)).toMatch(/larger than 20 MiB/);
    expect(checkAudioFile('a.mp3', MAX_FILE_BYTES)).toBeNull();
    expect(checkAudioFile('movie.mp4', 1000)).toMatch(/not an MP3, WAV, OGG or M4A/);
    expect(checkAudioFile('notes.txt', 1000, 'text/plain')).toMatch(/not an MP3/);
    expect(checkAudioFile('', 1000)).toMatch(/not an MP3/);
  });

  it('computes decoded memory and caps duration', () => {
    expect(decodedBytes(60, 2, 44100)).toBe(60 * 44100 * 2 * 4);
    expect(checkDecoded(180, 2, 44100)).toBeNull();
    expect(checkDecoded(MAX_DURATION_SECONDS, 2, 44100)).toBeNull();
    expect(checkDecoded(MAX_DURATION_SECONDS + 1, 2, 44100)).toMatch(/20 minutes/);
    expect(checkDecoded(0, 2, 44100)).toMatch(/no audio/);
    expect(checkDecoded(10, 0, 44100)).toMatch(/no audio/);
    expect(checkDecoded(Number.NaN, 2, 44100)).toMatch(/no audio/);
    // many channels at a high rate hit the memory cap before the duration cap
    expect(decodedBytes(600, 8, 96000)).toBeGreaterThan(MAX_DECODED_BYTES);
    expect(checkDecoded(600, 8, 96000)).not.toBeNull();
  });

  it('reads a WAV duration from its header without decoding', () => {
    const wav = encodeWav([new Float32Array(44100)], 44100);
    expect(wavDurationFromHeader(wav)).toBeCloseTo(1, 5);
    expect(wavDurationFromHeader(new Uint8Array(10))).toBeNull();
    expect(wavDurationFromHeader(new TextEncoder().encode('x'.repeat(100)))).toBeNull();
  });
});

describe('time', () => {
  it('formats and parses', () => {
    expect(formatTime(0)).toBe('0:00.000');
    expect(formatTime(83.5)).toBe('1:23.500');
    expect(formatTime(3723.25)).toBe('1:02:03.250');
    expect(formatTime(-5)).toBe('0:00.000');
    expect(formatTime(Number.NaN)).toBe('0:00.000');
    expect(parseTime('83.5')).toBe(83.5);
    expect(parseTime('1:23.5')).toBe(83.5);
    expect(parseTime('1:02:03.25')).toBe(3723.25);
    expect(parseTime(' 7 ')).toBe(7);
    expect(parseTime('.5')).toBe(0.5);
  });

  it('rejects things that are not times', () => {
    for (const bad of ['', '  ', 'abc', '1:75', '1:2:3:4', '-3', '1,5', '1:', ':30', '1e3']) {
      expect(parseTime(bad), bad).toBeNull();
    }
  });
});

describe('selection', () => {
  it('keeps start and end inside the file, ordered and apart', () => {
    expect(clampSelection({ start: -5, end: 99 }, 10)).toEqual({ start: 0, end: 10 });
    expect(clampSelection({ start: 8, end: 3 }, 10).end - clampSelection({ start: 8, end: 3 }, 10).start).toBeGreaterThanOrEqual(MIN_SELECTION_SECONDS);
    expect(clampSelection({ start: 10, end: 10 }, 10)).toEqual({ start: 10 - MIN_SELECTION_SECONDS, end: 10 });
    expect(clampSelection({ start: Number.NaN, end: Number.NaN }, 10)).toEqual({ start: 0, end: 10 });
    expect(clampSelection({ start: 0, end: 0 }, 0)).toEqual({ start: 0, end: 0 });
  });

  it('moves one handle without crossing the other', () => {
    expect(moveHandle({ start: 2, end: 8 }, 'start', 5, 10)).toEqual({ start: 5, end: 8 });
    expect(moveHandle({ start: 2, end: 8 }, 'start', 9, 10).start).toBeCloseTo(8 - MIN_SELECTION_SECONDS);
    expect(moveHandle({ start: 2, end: 8 }, 'end', 1, 10).end).toBeCloseTo(2 + MIN_SELECTION_SECONDS);
    expect(moveHandle({ start: 2, end: 8 }, 'end', 99, 10)).toEqual({ start: 2, end: 10 });
    expect(moveHandle({ start: 2, end: 8 }, 'start', -3, 10)).toEqual({ start: 0, end: 8 });
  });

  it('maps seconds to sample indexes inside the buffer', () => {
    expect(sampleRange({ start: 1, end: 2 }, 44100, 441000)).toEqual({ from: 44100, to: 88200 });
    expect(sampleRange({ start: 0, end: 99 }, 100, 500)).toEqual({ from: 0, to: 500 });
    expect(sampleRange({ start: 9, end: 3 }, 100, 500)).toEqual({ from: 500, to: 500 });
    expect(sampleRange({ start: -1, end: 1 }, 100, 500)).toEqual({ from: 0, to: 100 });
  });
});

describe('fades', () => {
  it('ramps linearly in and out', () => {
    expect(fadeGain(0, 100, 10, 10)).toBe(0);
    expect(fadeGain(5, 100, 10, 10)).toBeCloseTo(0.5);
    expect(fadeGain(10, 100, 10, 10)).toBe(1);
    expect(fadeGain(50, 100, 10, 10)).toBe(1);
    expect(fadeGain(94, 100, 10, 10)).toBeCloseTo(0.5);
    expect(fadeGain(99, 100, 10, 10)).toBe(0);
    expect(fadeGain(3, 100, 0, 0)).toBe(1);
  });

  it('limits fades to the selection and to a sane maximum', () => {
    expect(clampFades(1, 1, 10)).toEqual({ fadeIn: 1, fadeOut: 1 });
    const squeezed = clampFades(6, 6, 6);
    expect(squeezed.fadeIn + squeezed.fadeOut).toBeCloseTo(6);
    expect(clampFades(-1, Number.NaN, 5)).toEqual({ fadeIn: 0, fadeOut: 0 });
    expect(clampFades(999, 0, 999).fadeIn).toBe(MAX_FADE_SECONDS);
    expect(clampFades(1, 1, 0)).toEqual({ fadeIn: 0, fadeOut: 0 });
  });

  it('cuts a range, applies the fades and leaves the input alone', () => {
    const ch = new Float32Array(1000).fill(1);
    const [out] = cutWithFades([ch], 100, 600, 100, 1, 1); // 500 samples at 100 Hz, 1 s fades = 100 samples
    expect(out?.length).toBe(500);
    expect(out?.[0]).toBe(0);
    expect(out?.[50]).toBeCloseTo(0.5, 1);
    expect(out?.[250]).toBe(1);
    expect(out?.[499]).toBe(0);
    expect(ch.every((v) => v === 1)).toBe(true);
  });

  it('handles empty and stereo input', () => {
    expect(cutWithFades([], 0, 10, 100, 0, 0)).toEqual([]);
    expect(cutWithFades([new Float32Array(5)], 3, 3, 100, 1, 1)[0]?.length).toBe(0);
    const st = cutWithFades([new Float32Array(10).fill(0.5), new Float32Array(10).fill(-0.5)], 0, 10, 10, 0, 0);
    expect(st).toHaveLength(2);
    expect(st[1]?.[3]).toBe(-0.5);
    // a range that runs past the data reads silence rather than NaN
    expect(cutWithFades([new Float32Array(2).fill(1)], 0, 5, 10, 0, 0)[0]?.[4]).toBe(0);
  });
});

describe('waveform peaks', () => {
  it('takes the loudest sample per bucket across channels', () => {
    const a = Float32Array.from([0, 0.2, 0, 0, -0.9, 0, 0, 0]);
    const b = Float32Array.from([0, 0, 0.5, 0, 0, 0, 0, 0]);
    expect(Array.from(waveformPeaks([a, b], 4)).map((v) => Math.round(v * 10) / 10)).toEqual([0.2, 0.5, 0.9, 0]);
  });

  it('copes with empty input and more buckets than samples', () => {
    expect(Array.from(waveformPeaks([], 3))).toEqual([0, 0, 0]);
    expect(waveformPeaks([new Float32Array(2).fill(1)], 5)).toHaveLength(5);
    expect(waveformPeaks([new Float32Array(10)], 0)).toHaveLength(1);
  });
});

describe('WAV container', () => {
  it('writes a correct 16-bit PCM header', () => {
    const wav = encodeWav([Float32Array.from([0, 0.5, -0.5, 1]), Float32Array.from([0, 0, 0, 0])], 44100);
    const v = new DataView(wav.buffer);
    expect(ascii(wav, 0, 4)).toBe('RIFF');
    expect(v.getUint32(4, true)).toBe(wav.length - 8);
    expect(ascii(wav, 8, 4)).toBe('WAVE');
    expect(ascii(wav, 12, 4)).toBe('fmt ');
    expect(v.getUint32(16, true)).toBe(16);
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(28, true)).toBe(44100 * 2 * 2);
    expect(v.getUint16(32, true)).toBe(4);
    expect(v.getUint16(34, true)).toBe(16);
    expect(ascii(wav, 36, 4)).toBe('data');
    expect(v.getUint32(40, true)).toBe(4 * 2 * 2);
    expect(wav.length).toBe(wavByteLength(4, 2));
  });

  it('interleaves channels and converts samples', () => {
    const wav = encodeWav([Float32Array.from([1, -1]), Float32Array.from([0.5, 0])], 8000);
    const v = new DataView(wav.buffer);
    expect(v.getInt16(44, true)).toBe(0x7fff);
    expect(v.getInt16(46, true)).toBe(Math.round(0.5 * 0x7fff));
    expect(v.getInt16(48, true)).toBe(-0x8000);
    expect(v.getInt16(50, true)).toBe(0);
  });

  it('clips and tolerates bad samples; an empty buffer is just a header', () => {
    expect(floatToInt16(2)).toBe(0x7fff);
    expect(floatToInt16(-2)).toBe(-0x8000);
    expect(floatToInt16(Number.NaN)).toBe(0);
    expect(encodeWav([], 44100).length).toBe(44);
    expect(encodeWav([new Float32Array(0)], 44100).length).toBe(44);
  });
});

describe('export names and estimates', () => {
  it('names the file after the original', () => {
    expect(exportFileName('song.mp3', 'wav')).toBe('song-trimmed.wav');
    expect(exportFileName('My Song.final.M4A', 'mp3')).toBe('My Song.final-trimmed.mp3');
    expect(exportFileName('a/b:c.wav', 'mp3')).toBe('a-b-c-trimmed.mp3');
    expect(exportFileName('', 'wav')).toBe('audio-trimmed.wav');
    expect(exportFileName('.mp3', 'wav')).toBe('audio-trimmed.wav');
  });

  it('estimates MP3 size from bitrate', () => {
    expect(estimateMp3Bytes(10, 128)).toBe(160000);
    expect(estimateMp3Bytes(-1, 128)).toBe(0);
  });
});
