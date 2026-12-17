import { describe, expect, it } from 'vitest';
import {
  assessCapture,
  BLANK_MAX_BYTES,
  CHALLENGE_SIGNALS,
  chooseImage,
  decideEnqueue,
  isShowable,
  jobIdFor,
  screenshotCaption,
  shotKey,
} from './heuristics';

const base = { finalUrl: 'https://example.com/', status: 200, title: 'Example Domain', cfMitigated: false, requestUrls: ['https://example.com/'], frames: [] };
const BIG = BLANK_MAX_BYTES + 1;

describe('assessCapture', () => {
  it('accepts an ordinary page', () => {
    expect(assessCapture(base, BIG)).toEqual({ state: 'ok', signal: 'ok' });
  });

  it.each([
    ['the cf-mitigated header', { cfMitigated: true }, 'cf-mitigated'],
    ['a 403', { status: 403 }, 'status-403'],
    ['a 429', { status: 429 }, 'status-429'],
    ['a 503', { status: 503 }, 'status-503'],
    ['a Cloudflare challenge request', { requestUrls: ['https://example.com/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1'] }, 'challenge-request'],
    ['"Just a moment…"', { title: 'Just a moment...' }, 'title'],
    ['"Attention Required! | Cloudflare"', { title: 'Attention Required! | Cloudflare' }, 'title'],
    ['"Access Denied"', { title: 'Access Denied' }, 'title'],
    ['"Verify you are human"', { title: 'Please verify you are human' }, 'title'],
  ])('flags %s as a challenge', (_name, patch, signal) => {
    expect(assessCapture({ ...base, ...patch }, BIG)).toEqual({ state: 'challenge', signal });
  });

  it('flags a captcha frame that covers the viewport', () => {
    const frames = [{ url: 'https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html', width: 1280, height: 800 }];
    expect(assessCapture({ ...base, frames }, BIG)).toEqual({ state: 'challenge', signal: 'captcha-frame' });
  });

  it('does not flag a small captcha widget on an otherwise normal page', () => {
    const frames = [{ url: 'https://www.google.com/recaptcha/api2/anchor', width: 304, height: 78 }];
    expect(assessCapture({ ...base, frames }, BIG).state).toBe('ok');
  });

  it('does not treat a large non-captcha frame (a map or a video) as a challenge', () => {
    const frames = [{ url: 'https://www.google.com/maps/embed?pb=1', width: 1280, height: 800 }];
    expect(assessCapture({ ...base, frames }, BIG).state).toBe('ok');
    expect(assessCapture({ ...base, frames: [{ url: 'https://player.vimeo.com/video/1', width: 1280, height: 800 }] }, BIG).state).toBe('ok');
  });

  it('counts a full-size google recaptcha challenge', () => {
    const frames = [{ url: 'https://www.google.com/recaptcha/api2/bframe', width: 1000, height: 600 }];
    expect(assessCapture({ ...base, frames }, BIG).state).toBe('challenge');
  });

  it('treats a page of one colour as blank, and only below the size line', () => {
    expect(assessCapture(base, BLANK_MAX_BYTES - 1)).toEqual({ state: 'blank', signal: 'uniform' });
    expect(assessCapture(base, BLANK_MAX_BYTES).state).toBe('ok');
  });

  it.each([
    ['the browser\u2019s own error page', { finalUrl: 'chrome-error://chromewebdata/', status: null }],
    ['a page with no response', { status: null }],
    ['about:blank', { finalUrl: 'about:blank' }],
    ['a 404', { status: 404 }],
    ['a 500', { status: 500 }],
  ])('never shows %s', (_name, patch) => {
    expect(assessCapture({ ...base, ...patch }, BIG).state).toBe('error');
  });

  it('keeps the signals in one constant', () => {
    expect(CHALLENGE_SIGNALS.statuses).toEqual([403, 429, 503]);
    expect(CHALLENGE_SIGNALS.frameViewportShare).toBeGreaterThan(0);
  });
});

describe('job ids', () => {
  it('derives one stable id per destination', () => {
    expect(jobIdFor('https://example.com/a')).toBe(jobIdFor('https://example.com/a'));
    expect(jobIdFor('https://example.com/a')).not.toBe(jobIdFor('https://example.com/b'));
    expect(jobIdFor('https://example.com/a')).toMatch(/^shot-[0-9a-f]{40}$/);
    expect(shotKey('https://example.com/a')).toHaveLength(64);
  });
});

describe('decideEnqueue', () => {
  const now = 10_000_000;
  const ok = { state: 'ok' as const, takenAt: now - 10 * 60_000, finalUrl: 'https://example.com/', status: 200 };
  const input = { now, record: null, failedRecently: false, refreshMs: 60 * 60_000, hourCount: 0, hourlyCap: 60, waiting: 0, queueMax: 20 };

  it('queues when there is none', () => expect(decideEnqueue(input)).toBe('enqueue'));
  it('leaves a fresh one alone', () => expect(decideEnqueue({ ...input, record: ok })).toBe('fresh'));
  it('refreshes one older than the refresh age', () => {
    expect(decideEnqueue({ ...input, record: { ...ok, takenAt: now - 61 * 60_000 } })).toBe('enqueue');
    expect(decideEnqueue({ ...input, record: { ...ok, takenAt: now - 60 * 60_000 } })).toBe('enqueue');
    expect(decideEnqueue({ ...input, record: { ...ok, takenAt: now - 60 * 60_000 + 1 } })).toBe('fresh');
  });
  it('does not retry a failure that just happened', () => expect(decideEnqueue({ ...input, failedRecently: true })).toBe('failed-recently'));
  it('stops at the hourly cap', () => {
    expect(decideEnqueue({ ...input, hourCount: 59 })).toBe('enqueue');
    expect(decideEnqueue({ ...input, hourCount: 60 })).toBe('hourly-cap');
  });
  it('stops at the queue length cap', () => {
    expect(decideEnqueue({ ...input, waiting: 19 })).toBe('enqueue');
    expect(decideEnqueue({ ...input, waiting: 20 })).toBe('queue-full');
  });
  it('treats a stored challenge as a result too, so it is not retried on every visit', () => {
    expect(decideEnqueue({ ...input, record: { ...ok, state: 'challenge' } })).toBe('fresh');
  });
});

describe('image order', () => {
  it('prefers a usable screenshot, then the destination image, then nothing', () => {
    expect(chooseImage({ screenshot: true, ownImage: true })).toBe('screenshot');
    expect(chooseImage({ screenshot: true, ownImage: false })).toBe('screenshot');
    expect(chooseImage({ screenshot: false, ownImage: true })).toBe('preview');
    expect(chooseImage({ screenshot: false, ownImage: false })).toBe('none');
  });

  it('shows only an ok record', () => {
    const record = { takenAt: 1, finalUrl: 'https://example.com/', status: 200 };
    expect(isShowable({ ...record, state: 'ok' })).toBe(true);
    for (const state of ['challenge', 'blank', 'error'] as const) expect(isShowable({ ...record, state })).toBe(false);
    expect(isShowable(null)).toBe(false);
  });
});

describe('screenshotCaption', () => {
  const t = 1_000_000_000;
  it.each([
    [10_000, 'just now'],
    [12 * 60_000, '12 min ago'],
    [60 * 60_000, '1 hour ago'],
    [3 * 3600_000, '3 hours ago'],
    [86_400_000, '1 day ago'],
    [3 * 86_400_000, '3 days ago'],
  ])('ages %i ms as %s', (age, text) => {
    expect(screenshotCaption(t, t + age)).toBe(`Screenshot taken ${text} by this site\u2019s server`);
  });
  it('never goes negative when the clock moved', () => {
    expect(screenshotCaption(t + 5000, t)).toContain('just now');
  });
});
