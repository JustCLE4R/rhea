import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UrlShortenerTool from './index';

type Handler = (url: string, init: RequestInit) => { status: number; body: unknown } | undefined;

function mockApi(handler: Handler) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    const result = handler(url, init);
    if (!result) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'content-type': result.status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  });
  return calls;
}

function renderTool() {
  const rootRoute = createRootRoute({ component: UrlShortenerTool });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<RouterProvider router={router} />);
}

const health = { status: 'ok', timestamp: '2026-12-02T10:00:00.000Z' };
const link = {
  code: 'abcd2345',
  shortPath: '/s/abcd2345',
  targetUrl: 'https://example.com/long',
  createdAt: '2026-12-02T10:00:00.000Z',
  expiresAt: null,
  clickCount: 0,
  previewCount: 0,
  expired: false,
};

describe('URL Shortener tool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates locally before calling the API', async () => {
    const user = userEvent.setup();
    const calls = mockApi((url) => (url.endsWith('/health') ? { status: 200, body: health } : undefined));
    renderTool();

    await user.type(await screen.findByLabelText('Long link'), 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));
    expect(await screen.findByText('Only http:// and https:// links can be shortened.')).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes('/links'))).toHaveLength(0);
  });

  it('creates a link, shows the one-time owner token, then checks and deletes it', async () => {
    const user = userEvent.setup();
    const calls = mockApi((url, init) => {
      const method = init.method ?? 'GET';
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/links') && method === 'POST') return { status: 201, body: { ...link, code: 'my-launch', shortPath: '/s/my-launch', ownerToken: 'owner_tok_123' } };
      if (url.endsWith('/links/my-launch') && method === 'GET') return { status: 200, body: { ...link, code: 'my-launch', shortPath: '/s/my-launch', clickCount: 42, previewCount: 7 } };
      if (url.endsWith('/links/my-launch') && method === 'DELETE') return { status: 200, body: { code: 'my-launch', deleted: true } };
      return undefined;
    });
    renderTool();
    expect(await screen.findByText(/Visitors first see a preview page/)).toBeInTheDocument();

    await user.type(await screen.findByLabelText('Long link'), 'https://example.com/long');
    await user.click(screen.getByRole('switch', { name: 'Custom alias' }));
    await user.type(screen.getByLabelText('Alias'), 'My-Launch');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));

    expect(await screen.findByText('owner_tok_123')).toBeInTheDocument();
    expect(screen.getByText(/shown only once/)).toBeInTheDocument();
    const post = calls.find((c) => c.url.endsWith('/links'));
    expect(JSON.parse(String(post?.init.body))).toEqual({ url: 'https://example.com/long', expiresIn: 'never', alias: 'my-launch' });

    await user.click(screen.getByRole('button', { name: 'Manage this link' }));
    await user.click(screen.getByRole('button', { name: 'Show stats' }));
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getAllByText('Previews').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Continued').length).toBeGreaterThan(0);
    expect(screen.getByText('7')).toBeInTheDocument();
    const statsCall = calls.find((c) => c.url.endsWith('/links/my-launch') && (c.init.method ?? 'GET') === 'GET');
    expect(new Headers(statsCall?.init.headers).get('x-owner-token')).toBe('owner_tok_123');

    await user.click(screen.getByRole('button', { name: 'Delete link' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Deleted /s/my-launch'));
  });

  it('shows server errors and a sign-in hint when the access gate blocks the request', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    mockApi((url, init) => {
      if (url.endsWith('/health')) return { status: 200, body: health };
      if (url.endsWith('/links') && init.method === 'POST') {
        attempt += 1;
        return attempt === 1
          ? { status: 409, body: { type: 'about:blank', title: 'Conflict', status: 409, code: 'ALIAS_TAKEN', detail: 'This alias is already taken. Choose another one.' } }
          : undefined; // network/CORS failure, as when Cloudflare Access redirects to its login page
      }
      return undefined;
    });
    renderTool();

    await user.type(await screen.findByLabelText('Long link'), 'https://example.com/');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This alias is already taken');

    await user.click(screen.getByRole('button', { name: 'Shorten' }));
    expect(await screen.findByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/api/v1/url-shortener/health');
  });

  it('warns when the feature is disabled on the server', async () => {
    mockApi((url) => (url.endsWith('/health') ? { status: 200, body: { ...health, status: 'disabled' } } : undefined));
    renderTool();
    expect(await screen.findByText(/turned off on this server/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Shorten' })).toBeDisabled();
  });
});
