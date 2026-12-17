import { Worker } from 'bullmq';
import type { Logger } from 'pino';
import type { BackendEnv } from '../../../config/env';
import { startEgressProxy } from '../../../infra/egress-proxy';
import { createRedis } from '../../../infra/redis';
import { validateShortLinkTarget } from '../target-guard';
import { HttpScreenshotCapturer } from './capture-client';
import { processScreenshotJob } from './processor';
import { QUEUE_SCREENSHOT, type ScreenshotJobData } from './queue';
import { RedisShotStore } from './store';

/** The secret must be long enough not to be guessed by whatever else shares `browser_net`. */
export const MIN_SECRET_LENGTH = 32;

/**
 * Starts the screenshot side of the worker (Batch 4.9): the egress proxy for the browser, bound to this
 * container's address on `browser_net` only, and the concurrency-1 queue consumer. Returns null (and says why)
 * when the feature is off or not fully configured, so the worker keeps doing everything else.
 */
export async function startScreenshotWorker(env: BackendEnv, logger: Pick<Logger, 'info' | 'warn' | 'error'>): Promise<{ close(): Promise<void> } | null> {
  if (!env.URL_SHORTENER_SCREENSHOTS_ENABLED) return null;
  if (!env.REDIS_URL) {
    logger.error('URL_SHORTENER_SCREENSHOTS_ENABLED is true but REDIS_URL is missing; screenshots stay off.');
    return null;
  }
  const secret = env.SCREENSHOT_BROWSER_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    logger.error(`SCREENSHOT_BROWSER_SECRET must be set (at least ${MIN_SECRET_LENGTH} characters); screenshots stay off.`);
    return null;
  }
  if (!env.SCREENSHOT_PROXY_BIND) {
    logger.error("SCREENSHOT_PROXY_BIND must be the worker's address on browser_net; screenshots stay off.");
    return null;
  }

  // Every request the browser makes (the page, redirects, subresources, WebSockets) ends here and is judged
  // by the same SSRF policy as yt-dlp's (D23): public addresses only, the exact vetted IP is connected to.
  const proxy = await startEgressProxy({
    host: env.SCREENSHOT_PROXY_BIND,
    port: env.SCREENSHOT_PROXY_PORT,
    allowedPorts: [80, 443],
    onBlocked: (info) => logger.warn({ host: info.host, port: info.port, reason: info.reason }, 'browser egress blocked'),
  });

  const connection = createRedis(env.REDIS_URL, 'worker-screenshots');
  const storeConnection = createRedis(env.REDIS_URL, 'worker-screenshots-store', 'fail-fast');
  const deps = {
    store: new RedisShotStore(storeConnection),
    capturer: new HttpScreenshotCapturer({ baseUrl: env.SCREENSHOT_BROWSER_URL, secret }),
    guard: async (url: string) => {
      await validateShortLinkTarget(url, env.URL_SHORTENER_SITE_HOSTS);
    },
    hourlyCap: env.URL_SHORTENER_SCREENSHOT_HOURLY_CAP,
    logger,
  };
  const worker = new Worker<ScreenshotJobData>(QUEUE_SCREENSHOT, (job) => processScreenshotJob(job.data.url, deps), {
    connection,
    concurrency: 1,
    lockDuration: 60_000,
    maxStalledCount: 0,
  });
  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'screenshot job failed'));
  worker.on('error', (err) => logger.error({ err }, 'screenshot worker error'));
  logger.info({ proxy: proxy.url, browser: env.SCREENSHOT_BROWSER_URL, hourlyCap: env.URL_SHORTENER_SCREENSHOT_HOURLY_CAP }, 'screenshot worker started');

  return {
    close: async () => {
      await Promise.allSettled([worker.close(), proxy.close()]);
      await Promise.allSettled([connection.quit(), storeConnection.quit()]);
    },
  };
}
