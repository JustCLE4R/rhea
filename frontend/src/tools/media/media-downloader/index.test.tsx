import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import type { MediaInfo, MediaJob } from '@utilix/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MediaDownloaderTool from './index';
import { MEDIA_JOBS_STORAGE_KEY, serializePersistedJobs } from './logic';

const media: MediaInfo = {
  mediaId: 'media-1',
  expiresAt: '2026-12-01T01:00:00.000Z',
  platform: 'youtube',
  platformName: 'YouTube',
  extractorKey: 'Youtube',
  id: 'jNQXAC9IVRw',
  title: 'Me at the zoo',
  description: null,
  originalUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  canonicalUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  uploader: 'jawed',
  uploaderUrl: null,
  thumbnail: 'https://i.ytimg.com/vi/x/maxresdefault.jpg',
  duration: 19,
  uploadDate: '2005-04-24',
  viewCount: 380_000_000,
  likeCount: null,
  ageLimit: 0,
  availability: 'public',
  requiresAuthentication: false,
  downloadable: true,
  unavailableReason: null,
  formats: [],
  options: [
    { formatId: '230+140', kind: 'video', label: '240p · MP4 · H.264 + AAC', extension: 'mp4', height: 240, fps: 30, videoCodec: 'avc1', audioCodec: 'mp4a', requiresMerge: true, fileSize: null, fileSizeIsEstimate: false },
    { formatId: '269+140', kind: 'video', label: '144p · MP4 · H.264 + AAC', extension: 'mp4', height: 144, fps: 30, videoCodec: 'avc1', audioCodec: 'mp4a', requiresMerge: true, fileSize: 400_000, fileSizeIsEstimate: true },
    { formatId: '140', kind: 'audio', label: 'Audio · M4A · AAC · 130 kbps', extension: 'm4a', height: null, fps: null, videoCodec: null, audioCodec: 'mp4a', requiresMerge: false, fileSize: 309_288, fileSizeIsEstimate: false },
  ],
  subtitles: [{ language: 'en', name: 'English', automatic: false, formats: ['vtt'] }],
};

const jobDto = (overrides: Partial<MediaJob>): MediaJob => ({
  jobId: 'job-1',
  kind: 'video',
  status: 'queued',
  platform: 'youtube',
  title: 'Me at the zoo',
  formatId: '230+140',
  progress: 0,
  downloadedBytes: null,
  totalBytes: null,
  speed: null,
  eta: null,
  fileName: null,
  fileSize: null,
  mimeType: null,
  error: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  startedAt: null,
  completedAt: null,
  expiresAt: null,
  ...overrides,
});

const health = { status: 'ok', queue: { waiting: 0, active: 0, workers: 1 }, engine: null, timestamp: '2026-12-01T00:00:00.000Z' };

type Route = (url: string, init: RequestInit) => { status: number; body: unknown } | undefined;

function mockApi(route: Route) {
  const calls: { url: string; method: string; body: unknown; headers: Record<string, string> }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init.method ?? 'GET';
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: (init.headers ?? {}) as Record<string, string> });
    const result = route(url, init);
    if (!result) return new Response(JSON.stringify({ title: 'Not Found', status: 404 }), { status: 404 });
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'content-type': result.status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  });
  return calls;
}

function renderTool() {
  const rootRoute = createRootRoute({ component: MediaDownloaderTool });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<RouterProvider router={router} />);
}

// jsdom lacks the Pointer Capture API that Radix Select uses when opening via pointer.
if (typeof Element.prototype.hasPointerCapture !== 'function') {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
}

describe('Media Downloader tool', () => {
  afterEach(() => {
    window.localStorage.removeItem(MEDIA_JOBS_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  it('inspects a link, starts a download, polls it and auto-triggers the browser download when ready', { timeout: 15_000 }, async () => {
    const user = userEvent.setup();
    const autoDownloads: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      autoDownloads.push({ href: this.getAttribute('href') ?? '', download: this.getAttribute('download') ?? '' });
    });
    const calls = mockApi((url, init) => {
      const method = init.method ?? 'GET';
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/inspect')) return { status: 200, body: media };
      if (url.endsWith('/jobs') && method === 'POST') return { status: 202, body: { jobId: 'job-1', accessToken: 'tok+/=', status: 'queued' } };
      if (url.endsWith('/jobs/job-1') && method === 'GET') {
        return {
          status: 200,
          body: jobDto({ status: 'completed', progress: 100, fileName: 'Me at the zoo.mp4', fileSize: 635_505, mimeType: 'video/mp4', expiresAt: '2026-12-01T01:00:00.000Z' }),
        };
      }
      return undefined;
    });
    renderTool();

    await user.type(await screen.findByLabelText('Media link'), 'youtube.com/watch?v=jNQXAC9IVRw');
    await user.click(screen.getByRole('button', { name: 'Inspect' }));

    const details = await screen.findByRole('region', { name: 'Media details' });
    expect(within(details).getByRole('heading', { name: 'Me at the zoo' })).toBeInTheDocument();
    expect(within(details).getByText('YouTube')).toBeInTheDocument();
    expect(within(details).getByText('· 380M views')).toBeInTheDocument();
    expect(within(details).getByRole('link', { name: /Open on YouTube/ })).toHaveAttribute('rel', 'noopener noreferrer');
    // The thumbnail is loaded same-origin via the server proxy, never from the platform CDN.
    const thumbnail = details.querySelector('img');
    expect(thumbnail).toHaveAttribute('src', '/api/v1/media-downloader/thumbnails/media-1');
    // Falls back to the placeholder if the proxy can't load it.
    if (!thumbnail) throw new Error('thumbnail missing');
    fireEvent.error(thumbnail);
    expect(details.querySelector('img')).toBeNull();

    const inspectCall = calls.find((c) => c.url.endsWith('/inspect'));
    expect(inspectCall?.body).toEqual({ url: 'https://youtube.com/watch?v=jNQXAC9IVRw' });

    // First video option is preselected; choose the second one.
    expect(screen.getByRole('radio', { name: '240p · MP4 · H.264 + AAC' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: '144p · MP4 · H.264 + AAC' }));
    expect(screen.getByText('≈ 391 KB')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download' }));

    expect(calls.find((c) => c.url.endsWith('/jobs') && c.method === 'POST')?.body).toEqual({ kind: 'video', mediaId: 'media-1', formatId: '269+140' });

    const downloads = screen.getByRole('list', { name: 'Downloads' });
    expect(within(downloads).getByText('144p · MP4 · H.264 + AAC')).toBeInTheDocument();
    expect(within(downloads).getByText('Queued')).toBeInTheDocument();

    const save = await within(downloads).findByRole('link', { name: /Save file \(621 KB\)/ }, { timeout: 6000 });
    expect(save).toHaveAttribute('href', '/api/v1/media-downloader/jobs/job-1/file?token=tok%2B%2F%3D');
    expect(save).toHaveAttribute('download', 'Me at the zoo.mp4');
    expect(within(downloads).getByText('Ready')).toBeInTheDocument();

    const poll = calls.find((c) => c.url.endsWith('/jobs/job-1') && c.method === 'GET');
    expect(poll?.headers['x-job-token']).toBe('tok+/=');
    expect(autoDownloads).toEqual([
      {
        href: '/api/v1/media-downloader/jobs/job-1/file?token=tok%2B%2F%3D',
        download: 'Me at the zoo.mp4',
      },
    ]);
  });

  it('restores saved downloads from localStorage without re-triggering browser downloads for completed ones', async () => {
    const futureExpiry = new Date(Date.now() + 30 * 60_000).toISOString();
    window.localStorage.setItem(
      MEDIA_JOBS_STORAGE_KEY,
      serializePersistedJobs([
        {
          job: jobDto({
            jobId: 'job-saved',
            status: 'completed',
            progress: 100,
            fileName: 'Saved video.mp4',
            fileSize: 123_456,
            mimeType: 'video/mp4',
            expiresAt: futureExpiry,
          }),
          token: 'saved-tok',
          label: '1080p · MP4',
        },
      ]),
    );
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    mockApi((url) => (url.endsWith('/health') ? { status: 200, body: health } : undefined));

    renderTool();

    const downloads = await screen.findByRole('list', { name: 'Downloads' });
    expect(within(downloads).getByText('1080p · MP4')).toBeInTheDocument();
    const save = within(downloads).getByRole('link', { name: /Save file/ });
    expect(save).toHaveAttribute('href', '/api/v1/media-downloader/jobs/job-saved/file?token=saved-tok');
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('builds an audio conversion request', async () => {
    const user = userEvent.setup();
    const calls = mockApi((url, init) => {
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/inspect')) return { status: 200, body: media };
      if (url.endsWith('/jobs') && init.method === 'POST') return { status: 202, body: { jobId: 'job-2', accessToken: 't', status: 'queued' } };
      if (url.endsWith('/jobs/job-2')) return { status: 200, body: jobDto({ jobId: 'job-2', status: 'queued' }) };
      return undefined;
    });
    renderTool();
    await user.type(await screen.findByLabelText('Media link'), 'https://youtu.be/jNQXAC9IVRw');
    await user.click(screen.getByRole('button', { name: 'Inspect' }));
    await user.click(await screen.findByRole('tab', { name: 'Audio (1)' }));
    expect(screen.getByRole('radio', { name: 'Audio · M4A · AAC · 130 kbps' })).toBeChecked();
    await user.click(screen.getByRole('combobox', { name: 'Convert to' }));
    await user.click(await screen.findByRole('option', { name: 'MP3' }));
    await user.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.endsWith('/jobs') && c.method === 'POST')?.body).toEqual({
        kind: 'audio',
        mediaId: 'media-1',
        formatId: '140',
        audioFormat: 'mp3',
      }),
    );
    expect(screen.getByText('Audio · M4A · AAC · 130 kbps → MP3')).toBeInTheDocument();
  });

  it('shows client-side link errors without calling the server', async () => {
    const user = userEvent.setup();
    const calls = mockApi((url) => (url.endsWith('/health') ? { status: 200, body: health } : undefined));
    renderTool();
    await user.type(await screen.findByLabelText('Media link'), 'ftp://example.org/x');
    await user.click(screen.getByRole('button', { name: 'Inspect' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Only http:// and https:// links are supported.');
    expect(screen.getByLabelText('Media link')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.url.endsWith('/inspect'))).toBe(false);
  });

  it('shows server errors with a helpful hint', async () => {
    const user = userEvent.setup();
    mockApi((url) => {
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/inspect')) {
        return { status: 403, body: { type: 'about:blank', title: 'Forbidden', status: 403, detail: 'This media is age-restricted and requires signing in.', code: 'AGE_RESTRICTED' } };
      }
      return undefined;
    });
    renderTool();
    await user.type(await screen.findByLabelText('Media link'), 'https://www.youtube.com/watch?v=x');
    await user.click(screen.getByRole('button', { name: 'Inspect' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This media is age-restricted and requires signing in.');
    expect(alert).toHaveTextContent('Age-restricted media needs sign-in, which is not supported.');
    expect(screen.queryByRole('region', { name: 'Media details' })).not.toBeInTheDocument();
  });

  it('explains media that cannot be downloaded', async () => {
    const user = userEvent.setup();
    mockApi((url) => {
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/inspect')) return { status: 200, body: { ...media, downloadable: false, unavailableReason: 'DRM_PROTECTED', options: [] } };
      return undefined;
    });
    renderTool();
    await user.type(await screen.findByLabelText('Media link'), 'https://vimeo.com/1');
    await user.click(screen.getByRole('button', { name: 'Inspect' }));
    expect(await screen.findByText('This media is DRM-protected and cannot be downloaded.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
  });

  it('warns when the service is offline', async () => {
    mockApi((url) => (url.endsWith('/health') ? { status: 503, body: { ...health, status: 'disabled', queue: null } } : undefined));
    renderTool();
    expect(await screen.findByText('The media downloader is disabled on this server.')).toBeInTheDocument();
  });

  it('cancels an active download', async () => {
    const user = userEvent.setup();
    const calls = mockApi((url, init) => {
      const method = init.method ?? 'GET';
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/inspect')) return { status: 200, body: media };
      if (url.endsWith('/jobs') && method === 'POST') return { status: 202, body: { jobId: 'job-3', accessToken: 't3', status: 'queued' } };
      if (url.endsWith('/jobs/job-3') && method === 'DELETE') {
        return { status: 200, body: jobDto({ jobId: 'job-3', status: 'cancelled', error: { code: 'JOB_CANCELLED', message: 'The download was cancelled.' } }) };
      }
      if (url.endsWith('/jobs/job-3')) return { status: 200, body: jobDto({ jobId: 'job-3', status: 'queued' }) };
      return undefined;
    });
    renderTool();
    await user.type(await screen.findByLabelText('Media link'), 'https://youtu.be/x');
    await user.click(screen.getByRole('button', { name: 'Inspect' }));
    await user.click(await screen.findByRole('button', { name: 'Download' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'DELETE')?.headers['x-job-token']).toBe('t3');
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('list', { name: 'Downloads' })).not.toBeInTheDocument();
  });
});
