import { type ReactElement, useCallback, useEffect, useRef, useState } from 'react';

/**
 * Hosts one of the static `/sandbox/*.html` pages in a hidden `<iframe sandbox="allow-scripts">`.
 * The frame has an opaque origin (never add `allow-same-origin`), so code inside it cannot read the
 * app's cookies, storage or DOM; nginx gives each sandbox page its own narrow CSP (`docs/design/deployment.md` §3).
 *
 * Messages are accepted only when `event.source` is this frame's window; outgoing messages use
 * `'*'` because an opaque origin cannot be targeted by name.
 */
export interface SandboxFrame<TOut, TIn> {
  /** Render this somewhere in the tool (it is visually hidden). */
  frame: ReactElement;
  /** True once the sandbox page posted `{ type: 'ready' }`. */
  ready: boolean;
  post: (message: TOut) => void;
  /** Registers a listener for messages from the sandbox; returns an unsubscribe function. */
  subscribe: (listener: (message: TIn) => void) => () => void;
  /** Tears the frame down and loads a fresh one (e.g. after a hang). */
  reload: () => void;
}

export function useSandboxFrame<TOut, TIn extends { type: string }>(src: string, title: string): SandboxFrame<TOut, TIn> {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const listeners = useRef(new Set<(message: TIn) => void>());
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data: unknown = event.data;
      if (typeof data !== 'object' || data === null || typeof (data as { type?: unknown }).type !== 'string') return;
      if ((data as { type: string }).type === 'ready') {
        setReady(true);
        return;
      }
      for (const listener of listeners.current) listener(data as TIn);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const post = useCallback((message: TOut) => {
    iframeRef.current?.contentWindow?.postMessage(message, '*');
  }, []);

  const subscribe = useCallback((listener: (message: TIn) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const reload = useCallback(() => {
    setReady(false);
    setGeneration((g) => g + 1);
  }, []);

  const frame = (
    <iframe
      key={generation}
      ref={iframeRef}
      src={src}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      aria-hidden
      tabIndex={-1}
      className="pointer-events-none absolute h-0 w-0 border-0 opacity-0"
    />
  );

  return { frame, ready, post, subscribe, reload };
}
