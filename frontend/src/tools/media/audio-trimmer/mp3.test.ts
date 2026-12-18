import { describe, expect, it } from 'vitest';
import { encodeMp3, MP3_NOTICE } from './mp3';

const noYield = () => Promise.resolve();

function sine(seconds: number, rate: number, freq: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / rate);
  return out;
}

describe('MP3 export (real LAME, pure JS)', () => {
  it('encodes stereo audio into MPEG audio frames of about the right size', async () => {
    const left = sine(2, 44100, 440);
    const right = sine(2, 44100, 660);
    const progress: number[] = [];
    const r = await encodeMp3({
      channels: [left, right],
      sampleRate: 44100,
      kbps: 128,
      yieldToUi: noYield,
      onProgress: (f) => progress.push(f),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 2 s at 128 kbit/s is 32,000 bytes; LAME's padding and delay add a little.
    expect(r.bytes.length).toBeGreaterThan(30000);
    expect(r.bytes.length).toBeLessThan(36000);
    // Frame sync: 11 set bits, MPEG-1 Layer III.
    expect(r.bytes[0]).toBe(0xff);
    expect((r.bytes[1] ?? 0) & 0xfe).toBe(0xfa);
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((p, i) => i === 0 || p >= (progress[i - 1] ?? 0))).toBe(true);
  });

  it('encodes mono and a lower bitrate to a smaller file', async () => {
    const mono = sine(2, 44100, 440);
    const a = await encodeMp3({ channels: [mono], sampleRate: 44100, kbps: 96, yieldToUi: noYield });
    const b = await encodeMp3({ channels: [mono], sampleRate: 44100, kbps: 192, yieldToUi: noYield });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.bytes.length).toBeLessThan(b.bytes.length);
  });

  it('stops when cancelled, before and during the run', async () => {
    const data = sine(5, 44100, 440);
    const pre = new AbortController();
    pre.abort();
    expect(await encodeMp3({ channels: [data], sampleRate: 44100, kbps: 128, signal: pre.signal })).toEqual({
      ok: false,
      cancelled: true,
      error: null,
    });
    const mid = new AbortController();
    const r = await encodeMp3({
      channels: [data],
      sampleRate: 44100,
      kbps: 128,
      signal: mid.signal,
      yieldToUi: () => {
        mid.abort();
        return Promise.resolve();
      },
    });
    expect(r).toEqual({ ok: false, cancelled: true, error: null });
  });

  it('refuses empty and too many channels with a plain message', async () => {
    expect(await encodeMp3({ channels: [new Float32Array(0)], sampleRate: 44100, kbps: 128 })).toMatchObject({
      ok: false,
      cancelled: false,
    });
    expect(await encodeMp3({ channels: [], sampleRate: 44100, kbps: 128 })).toMatchObject({ ok: false });
    const three = [sine(1, 44100, 1), sine(1, 44100, 1), sine(1, 44100, 1)];
    expect(await encodeMp3({ channels: three, sampleRate: 44100, kbps: 128 })).toMatchObject({ ok: false });
  });

  it('carries the LAME licence notice', () => {
    expect(MP3_NOTICE).toMatch(/LAME/);
    expect(MP3_NOTICE).toMatch(/LGPL/);
  });
});
