import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useSandboxFrame } from './SandboxFrame';

describe('useSandboxFrame', () => {
  it('renders an opaque-origin sandboxed iframe and routes messages only from that frame', () => {
    const received = vi.fn();
    const states: boolean[] = [];
    function Harness() {
      const sandbox = useSandboxFrame<{ type: string }, { type: string; value?: number }>('/sandbox/js-runner.html', 'Test sandbox');
      useEffect(() => sandbox.subscribe(received), [sandbox]);
      states.push(sandbox.ready);
      return sandbox.frame;
    }
    const { container } = render(<Harness />);
    const iframe = container.querySelector('iframe');
    if (!iframe) throw new Error('iframe missing');
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe.getAttribute('src')).toBe('/sandbox/js-runner.html');
    expect(iframe).toHaveAttribute('aria-hidden', 'true');

    // Messages from another source are ignored.
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'ready' }, source: window }));
    });
    expect(states.at(-1)).toBe(false);

    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'ready' }, source: iframe.contentWindow }));
    });
    expect(states.at(-1)).toBe(true);

    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'console', value: 1 }, source: iframe.contentWindow }));
      window.dispatchEvent(new MessageEvent('message', { data: 'not an object', source: iframe.contentWindow }));
    });
    expect(received).toHaveBeenCalledTimes(1);
    expect(received).toHaveBeenCalledWith({ type: 'console', value: 1 });
  });
});
