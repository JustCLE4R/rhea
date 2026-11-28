import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CodeTextarea } from './CodeTextarea';
import { CopyButton } from './CopyButton';
import { matchesAccept } from './FileDropzone';
import { ToolErrorBoundary } from './ToolErrorBoundary';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function Bomb({ explode }: { explode: boolean }) {
  if (explode) throw new Error('kaboom');
  return <p>tool is fine</p>;
}

describe('ToolErrorBoundary', () => {
  it('contains a crash and recovers via "Reset tool"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Harness() {
      const [explode, setExplode] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setExplode(false)}>
            fix
          </button>
          <ToolErrorBoundary toolName="Demo">
            <Bomb explode={explode} />
          </ToolErrorBoundary>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByRole('alert')).toHaveTextContent('Demo crashed');
    expect(screen.getByText('kaboom')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'fix' }));
    await user.click(screen.getByRole('button', { name: /reset tool/i }));
    expect(screen.getByText('tool is fine')).toBeInTheDocument();
  });

  it('resets automatically when resetKey changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <ToolErrorBoundary resetKey="a">
        <Bomb explode />
      </ToolErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <ToolErrorBoundary resetKey="b">
        <Bomb explode={false} />
      </ToolErrorBoundary>,
    );
    expect(screen.getByText('tool is fine')).toBeInTheDocument();
  });
});

describe('CopyButton', () => {
  it('writes to the clipboard and shows a checkmark state', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    render(<CopyButton value="secret" label="Copy" />);

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('secret');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('is disabled for empty values', () => {
    render(<CopyButton value="" />);
    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('CodeTextarea', () => {
  it('shows counts, clears input, and renders errors accessibly', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState('a🚀\nb');
      return <CodeTextarea label="Input" value={value} onChange={setValue} error="Bad input" />;
    }
    render(<Harness />);

    const field = screen.getByLabelText('Input');
    expect(screen.getByText(/4 chars · 2 lines/)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Bad input');

    await act(() => user.click(screen.getByRole('button', { name: /clear/i })));
    expect(field).toHaveValue('');
  });

  it('is read-only with a copy button when no onChange is provided', () => {
    render(<CodeTextarea label="Output" value="done" />);
    expect(screen.getByLabelText('Output')).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /clear/i })).not.toBeInTheDocument();
  });
});

describe('matchesAccept', () => {
  const png = { name: 'photo.PNG', type: 'image/png' };
  const pdf = { name: 'doc.pdf', type: 'application/pdf' };

  it.each([
    [png, undefined, true],
    [png, 'image/*', true],
    [png, '.png', true],
    [png, 'application/pdf', false],
    [pdf, 'image/*, application/pdf', true],
    [pdf, '.jpg,.png', false],
  ])('%o with accept=%s -> %s', (file, accept, expected) => {
    expect(matchesAccept(file, accept)).toBe(expected);
  });
});
