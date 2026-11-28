import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export interface ToolErrorBoundaryProps {
  children: ReactNode;
  /** Shown in the fallback, e.g. "JSON Formatter". */
  toolName?: string;
  /** When this value changes (e.g. the route slug), the boundary resets automatically. */
  resetKey?: string;
}

interface ToolErrorBoundaryState {
  error: Error | null;
}

/**
 * Isolates a single tool: a crash inside it renders an inline alert instead of
 * unmounting the app shell, sidebar, or navigation.
 */
export class ToolErrorBoundary extends Component<ToolErrorBoundaryProps, ToolErrorBoundaryState> {
  override state: ToolErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ToolErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[tool:${this.props.toolName ?? 'unknown'}]`, error, info.componentStack);
  }

  override componentDidUpdate(prevProps: ToolErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.reset();
    }
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isChunkError = /dynamically imported module|Failed to fetch|Loading chunk/i.test(
      error.message,
    );

    return (
      <div
        role="alert"
        className="mx-auto mt-8 flex max-w-xl flex-col gap-4 rounded-lg border border-destructive/30 bg-destructive/5 p-6"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="font-semibold">
              {this.props.toolName ? `${this.props.toolName} crashed` : 'This tool crashed'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isChunkError
                ? 'The tool could not be downloaded. The app may have been updated — reload the page to get the latest version.'
                : 'Something went wrong inside this tool. The rest of the app is unaffected.'}
            </p>
            <pre className="mt-2 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-pre-wrap">
              {error.message}
            </pre>
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={this.reset}>
            <RotateCcw aria-hidden />
            Reset tool
          </Button>
          {isChunkError && (
            <Button type="button" size="sm" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          )}
        </div>
      </div>
    );
  }
}
