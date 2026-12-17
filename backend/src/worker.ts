import { Queue, Worker } from 'bullmq';
import { parseEnv } from './config/env';
import { startEgressProxy } from './infra/egress-proxy';
import { createLogger } from './infra/logger';
import { createPrismaClient } from './infra/prisma';
import { createRedis } from './infra/redis';
import { mediaConfigFromEnv } from './modules/media-downloader/config';
import { YtDlpExtractor } from './modules/media-downloader/extractor/ytdlp';
import {
  CANCEL_CHANNEL,
  type DownloadJobData,
  type InspectJobData,
  type InspectJobResult,
  QUEUE_DOWNLOAD,
  QUEUE_INSPECT,
  QUEUE_MAINTENANCE,
  RedisMediaStateStore,
} from './modules/media-downloader/queue';
import { startScreenshotWorker } from './modules/url-shortener/screenshot/worker';
import { PrismaMediaJobRepository } from './modules/media-downloader/repository';
import { LocalMediaStorage } from './modules/media-downloader/storage';
import { processDownload, processInspect, processMaintenance, type ProcessorDeps } from './modules/media-downloader/worker/processors';

/**
 * Background worker (`dist/worker.js`, `worker` container): runs yt-dlp/ffmpeg for inspections
 * and downloads, plus periodic maintenance. Holds the egress proxy that enforces the SSRF policy
 * for every connection yt-dlp makes.
 */
async function main(): Promise<void> {
  const env = parseEnv();
  const logger = createLogger(env.LOG_LEVEL, 'worker');
  // Short-link screenshots (Batch 4.9) are independent of the media downloader: either may run alone.
  const screenshots = await startScreenshotWorker(env, logger);
  if (!env.MEDIA_DOWNLOADER_ENABLED || !env.DATABASE_URL || !env.REDIS_URL) {
    if (!screenshots) logger.warn('MEDIA_DOWNLOADER_ENABLED is false (or DATABASE_URL/REDIS_URL missing) and screenshots are off; worker idle.');
    // Stay alive without work so `restart: unless-stopped` doesn't crash-loop.
    await new Promise<void>((resolve) => process.once('SIGTERM', () => resolve()));
    await screenshots?.close();
    return;
  }

  const config = mediaConfigFromEnv(env);
  const prisma = createPrismaClient(env.DATABASE_URL, env.DATABASE_CONNECTION_LIMIT);
  const connection = createRedis(env.REDIS_URL, 'worker');
  const subscriber = createRedis(env.REDIS_URL, 'worker-cancel');
  const repository = new PrismaMediaJobRepository(prisma.mediaDownloadJob);
  const storage = new LocalMediaStorage(config.storagePath);
  const state = new RedisMediaStateStore(connection);

  const proxy = await startEgressProxy({
    allowedPorts: config.egressPorts,
    onBlocked: (info) => logger.warn({ host: info.host, port: info.port, reason: info.reason }, 'egress blocked'),
  });

  const extractor = new YtDlpExtractor({
    ytDlpPath: config.ytDlpPath,
    ffmpegPath: config.ffmpegPath,
    denoPath: config.denoPath,
    proxyUrl: proxy.url,
    maxDurationSeconds: config.maxDurationSeconds,
    onDiagnostics: (d) =>
      logger.warn({ operation: d.operation, exitCode: d.exitCode, durationMs: d.durationMs, stderr: d.stderrTail.slice(-4000) }, 'yt-dlp run failed'),
  });

  const publishEngineStatus = async () => {
    const info = await extractor.engineInfo();
    await state.saveEngineStatus({ ...info, checkedAt: new Date().toISOString() }, 30 * 60);
    return info;
  };
  const engine = await publishEngineStatus();
  logger.info({ ...engine, proxy: proxy.url }, 'media worker engine status');
  if (!engine.ytDlpVersion) logger.error('yt-dlp is not runnable; inspections and downloads will fail.');

  const deps: ProcessorDeps = { config, repository, storage, extractor, logger };

  const inspectWorker = new Worker<InspectJobData, InspectJobResult>(
    QUEUE_INSPECT,
    (job, _token, signal) => processInspect(job.data, deps, signal),
    { connection, concurrency: config.inspectConcurrency },
  );

  const downloadQueue = new Queue<DownloadJobData>(QUEUE_DOWNLOAD, { connection });
  const downloadWorker = new Worker<DownloadJobData>(
    QUEUE_DOWNLOAD,
    (job, _token, signal) => processDownload(job.data.jobId, deps, signal),
    { connection, concurrency: config.maxConcurrentJobs, lockDuration: 60_000, maxStalledCount: 1 },
  );

  const maintenanceQueue = new Queue(QUEUE_MAINTENANCE, { connection });
  await maintenanceQueue.upsertJobScheduler('media-downloader-cleanup', { every: config.cleanupIntervalMs }, { name: 'cleanup' });
  const maintenanceWorker = new Worker(
    QUEUE_MAINTENANCE,
    async () => {
      await publishEngineStatus().catch((err: unknown) => logger.warn({ err }, 'engine status refresh failed'));
      return processMaintenance({
        config,
        repository,
        storage,
        logger,
        getQueueState: (jobId) => downloadQueue.getJobState(jobId),
      });
    },
    { connection, concurrency: 1 },
  );

  // Recover from a previous crash right away instead of waiting for the first scheduled sweep.
  await maintenanceQueue.add('startup-cleanup', {}, { removeOnComplete: true, removeOnFail: 100 });

  for (const worker of [inspectWorker, downloadWorker, maintenanceWorker]) {
    worker.on('failed', (job, err) => logger.error({ queue: worker.name, jobId: job?.id, err }, 'queue job failed'));
    worker.on('error', (err) => logger.error({ queue: worker.name, err }, 'worker error'));
  }

  await subscriber.subscribe(CANCEL_CHANNEL);
  subscriber.on('message', (channel, jobId) => {
    if (channel !== CANCEL_CHANNEL) return;
    if (downloadWorker.cancelJob(jobId, 'cancelled')) logger.info({ jobId }, 'cancelling running download');
  });

  logger.info({ concurrency: config.maxConcurrentJobs, inspectConcurrency: config.inspectConcurrency }, 'media worker started');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'media worker shutting down');
    // Abort running yt-dlp processes (jobs are marked failed with a "server restart" message).
    downloadWorker.cancelAllJobs('shutdown');
    inspectWorker.cancelAllJobs('shutdown');
    await Promise.allSettled([inspectWorker.close(), downloadWorker.close(), maintenanceWorker.close()]);
    await Promise.allSettled([downloadQueue.close(), maintenanceQueue.close(), proxy.close(), screenshots?.close()]);
    await Promise.allSettled([subscriber.quit(), connection.quit(), prisma.$disconnect()]);
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error('Failed to start @rhea/backend worker:', err);
  process.exit(1);
});
