import { type ChildProcess, spawn as nodeSpawn, type SpawnOptions } from 'node:child_process';

/**
 * Safe native-binary runner: `spawn` with an argument array and `shell: false`, a fixed
 * executable path, a minimal environment, hard timeouts, output caps, and process-tree
 * termination (the child gets its own process group on POSIX so ffmpeg grandchildren die too).
 */

export type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface RunOptions {
  command: string;
  args: readonly string[];
  timeoutMs: number;
  signal?: AbortSignal;
  cwd?: string;
  /** Extra environment variables. The parent environment is NOT inherited (only PATH/HOME/locale). */
  env?: Record<string, string>;
  /** Keep stdout in memory (e.g. `yt-dlp -J`); capped by `maxStdoutBytes`. */
  collectStdout?: boolean;
  maxStdoutBytes?: number;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
  /** Grace period between SIGTERM and SIGKILL. */
  killGraceMs?: number;
  spawnFn?: SpawnFn;
}

export interface RunResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  /** Last ~64 KB of stderr, for error classification and server-side logs only. */
  stderrTail: string;
  timedOut: boolean;
  aborted: boolean;
  outputLimitExceeded: boolean;
  durationMs: number;
}

const STDERR_TAIL_BYTES = 64 * 1024;

function lineSplitter(onLine?: (line: string) => void): (chunk: string) => void {
  let buffer = '';
  return (chunk: string) => {
    if (!onLine) return;
    buffer += chunk;
    let index = buffer.search(/\r?\n|\r/);
    while (index !== -1) {
      const line = buffer.slice(0, index);
      const sepLength = buffer.startsWith('\r\n', index) ? 2 : 1;
      buffer = buffer.slice(index + sepLength);
      if (line.length > 0) onLine(line);
      index = buffer.search(/\r?\n|\r/);
    }
    if (buffer.length > 64 * 1024) buffer = buffer.slice(-64 * 1024); // never grow unbounded
  };
}

/** Kills a process and all of its descendants. */
export function killProcessTree(child: ChildProcess, signal: NodeJS.Signals, spawnFn: SpawnFn = nodeSpawn): void {
  if (child.exitCode !== null) return;
  if (child.pid === undefined) {
    child.kill(signal);
    return;
  }
  try {
    if (process.platform === 'win32') {
      spawnFn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false, windowsHide: true });
    } else {
      process.kill(-child.pid, signal); // negative pid = the whole process group
    }
  } catch {
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  }
}

export function runProcess(options: RunOptions): Promise<RunResult> {
  const spawnFn = options.spawnFn ?? nodeSpawn;
  const started = Date.now();
  const maxStdout = options.maxStdoutBytes ?? 32 * 1024 * 1024;

  return new Promise<RunResult>((resolve, reject) => {
    if (options.signal?.aborted) {
      resolve({
        exitCode: null,
        signal: null,
        stdout: '',
        stderrTail: '',
        timedOut: false,
        aborted: true,
        outputLimitExceeded: false,
        durationMs: 0,
      });
      return;
    }

    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: process.env.HOME ?? '/tmp',
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      PYTHONUNBUFFERED: '1',
      PYTHONIOENCODING: 'utf-8',
      ...(process.platform === 'win32' && process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      ...options.env,
    };

    let child: ChildProcess;
    try {
      child = spawnFn(options.command, options.args, {
        cwd: options.cwd,
        env,
        shell: false,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to start process.'));
      return;
    }

    const stdoutChunks: string[] = [];
    let stdoutBytes = 0;
    let stderrTail = '';
    let timedOut = false;
    let aborted = false;
    let outputLimitExceeded = false;
    let killTimer: NodeJS.Timeout | undefined;
    let settled = false;

    const terminate = () => {
      killProcessTree(child, 'SIGTERM', spawnFn);
      killTimer ??= setTimeout(() => killProcessTree(child, 'SIGKILL', spawnFn), options.killGraceMs ?? 5_000);
      killTimer.unref();
    };

    const timeout = setTimeout(() => {
      timedOut = true;
      terminate();
    }, options.timeoutMs);
    timeout.unref();

    const onAbort = () => {
      aborted = true;
      terminate();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const stdoutLines = lineSplitter(options.onStdoutLine);
    const stderrLines = lineSplitter(options.onStderrLine);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdoutLines(chunk);
      if (options.collectStdout) {
        stdoutBytes += Buffer.byteLength(chunk);
        if (stdoutBytes > maxStdout) {
          if (!outputLimitExceeded) {
            outputLimitExceeded = true;
            terminate();
          }
          return;
        }
        stdoutChunks.push(chunk);
      }
    });
    child.stderr?.on('data', (chunk: string) => {
      stderrLines(chunk);
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_BYTES);
    });

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener('abort', onAbort);
      resolve({
        exitCode,
        signal,
        stdout: stdoutChunks.join(''),
        stderrTail,
        timedOut,
        aborted,
        outputLimitExceeded,
        durationMs: Date.now() - started,
      });
    };

    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.once('close', finish);
  });
}
