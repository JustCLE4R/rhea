import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultPreferences, usePreferences } from '@/store/preferences';
import { Providers } from './providers';
import { createAppRouter } from './router';

function renderApp(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
}

beforeEach(() => {
  usePreferences.setState(defaultPreferences);
});

describe('app shell integration', () => {
  it('renders the dashboard with every registered tool', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'All tools' })).toBeInTheDocument();
    const grid = screen.getByRole('region', { name: 'Tools' });
    expect(within(grid).getByRole('link', { name: 'JSON Formatter & Validator' })).toBeInTheDocument();
    expect(within(grid).getByRole('link', { name: 'Base64 Encoder / Decoder' })).toBeInTheDocument();
    expect(within(grid).getByRole('link', { name: 'Password Generator' })).toBeInTheDocument();
  });

  it('filters the dashboard by category pill', async () => {
    const user = userEvent.setup();
    renderApp('/');
    await user.click(await screen.findByRole('button', { name: /^Generators/ }));
    const grid = screen.getByRole('region', { name: 'Tools' });
    await waitFor(() =>
      expect(within(grid).queryByRole('link', { name: 'JSON Formatter & Validator' })).not.toBeInTheDocument(),
    );
    expect(within(grid).getByRole('link', { name: 'Password Generator' })).toBeInTheDocument();
  });

  it('lazy-loads a tool by slug and records it as recently used', async () => {
    renderApp('/tools/json-formatter');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'JSON Formatter & Validator' }),
    ).toBeInTheDocument();
    expect(usePreferences.getState().recentTools[0]).toBe('json-formatter');
  });

  it('runs tool logic end-to-end (invalid JSON shows a located error)', async () => {
    const user = userEvent.setup();
    renderApp('/tools/json-formatter');
    const input = await screen.findByLabelText('Input');
    await user.click(input);
    await user.paste('{"a": 1,}');
    expect(await screen.findByText(/Line 1, column 8: Trailing comma/)).toBeInTheDocument();
  });

  it('toggles a favorite from the tool header', async () => {
    const user = userEvent.setup();
    renderApp('/tools/base64-codec');
    await user.click(await screen.findByRole('button', { name: /^Favorite$/ }));
    expect(usePreferences.getState().favorites).toEqual(['base64-codec']);
  });

  it('shows a not-found page for unknown tools and routes', async () => {
    renderApp('/tools/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Tool not found' })).toBeInTheDocument();
  });

  it('shows a not-found page for unknown categories', async () => {
    renderApp('/category/nope');
    expect(await screen.findByRole('heading', { name: 'Category not found' })).toBeInTheDocument();
  });
});
