import { describe, expect, it } from 'vitest';
import { runProcess } from './runner';

const node = process.execPath;

describe('runProcess', () => {
  it('collects stdout, splits lines and reports the exit code', async () => {
    const lines: string[] = [];
    const result = await runProcess({
      command: node,
      args: ['-e', "process.stdout.write('a\\nb\\r\\nc'); process.stderr.write('warn\\n'); process.exit(3)"],
      timeoutMs: 10_000,
      collectStdout: true,
      onStdoutLine: (l) => lines.push(l),
    });
    expect(result.exitCode).toBe(3);
    expect(result.stdout).toBe('a\nb\r\nc');
    expect(lines).toEqual(['a', 'b']);
    expect(result.stderrTail).toContain('warn');
  });

  it('passes arguments verbatim without a shell (no injection)', async () => {
    const hostile = 'https://x.com/$(touch /tmp/pwned);rm -rf / | cat `id` && echo "q"';
    const result = await runProcess({
      command: node,
      args: ['-e', 'process.stdout.write(process.argv[1])', hostile],
      timeoutMs: 10_000,
      collectStdout: true,
    });
    expect(result.stdout).toBe(hostile);
  });

  it('does not inherit arbitrary parent environment variables', async () => {
    process.env.UTILIX_SECRET_TEST = 'should-not-leak';
    try {
      const result = await runProcess({
        command: node,
        args: ['-e', "process.stdout.write(String(process.env.UTILIX_SECRET_TEST ?? 'unset'))"],
        timeoutMs: 10_000,
        collectStdout: true,
      });
      expect(result.stdout).toBe('unset');
    } finally {
      delete process.env.UTILIX_SECRET_TEST;
    }
  });

  it('kills the process on timeout', async () => {
    const result = await runProcess({ command: node, args: ['-e', 'setInterval(() => {}, 1000)'], timeoutMs: 300, killGraceMs: 500 });
    expect(result.timedOut).toBe(true);
    expect(result.exitCode).not.toBe(0);
  });

  it('kills the process when aborted', async () => {
    const controller = new AbortController();
    const pending = runProcess({ command: node, args: ['-e', 'setInterval(() => {}, 1000)'], timeoutMs: 10_000, signal: controller.signal, killGraceMs: 500 });
    setTimeout(() => controller.abort(), 200);
    const result = await pending;
    expect(result.aborted).toBe(true);
  });

  it('returns immediately for an already-aborted signal', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runProcess({ command: node, args: ['-e', ''], timeoutMs: 1000, signal: controller.signal });
    expect(result.aborted).toBe(true);
    expect(result.durationMs).toBe(0);
  });

  it('caps collected stdout and terminates runaway output', async () => {
    const result = await runProcess({
      command: node,
      args: ['-e', "const s='x'.repeat(65536); setInterval(() => process.stdout.write(s), 1)"],
      timeoutMs: 10_000,
      collectStdout: true,
      maxStdoutBytes: 256 * 1024,
      killGraceMs: 500,
    });
    expect(result.outputLimitExceeded).toBe(true);
    expect(result.stdout.length).toBeLessThanOrEqual(256 * 1024);
  });

  it('rejects when the executable does not exist', async () => {
    await expect(runProcess({ command: '/definitely/not/here/yt-dlp', args: [], timeoutMs: 1000 })).rejects.toThrow();
  });
});
