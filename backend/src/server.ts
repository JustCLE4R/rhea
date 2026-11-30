import { buildApp, type AppDependencies } from './app';
import { parseEnv } from './config/env';
import { createLogger } from './infra/logger';
import { createPrismaClient } from './infra/prisma';
import { createRedis } from './infra/redis';
import { mediaConfigFromEnv } from './modules/media-downloader/config';
import { BullMediaQueue, RedisMediaStateStore } from './modules/media-downloader/queue';
import { PrismaMediaJobRepository } from './modules/media-downloader/repository';
import { MediaDownloaderService } from './modules/media-downloader/service';
import { LocalMediaStorage } from './modules/media-downloader/storage';

async function main(): Promise<void> {
  const env = parseEnv();
  const logger = createLogger(env.LOG_LEVEL, 'api');
  const closers: (() => Promise<unknown>)[] = [];
  let deps: AppDependencies = {};

  if (env.MEDIA_DOWNLOADER_ENABLED && env.DATABASE_URL && env.REDIS_URL) {
    const config = mediaConfigFromEnv(env);
    const prisma = createPrismaClient(env.DATABASE_URL, env.DATABASE_CONNECTION_LIMIT);
    const redis = createRedis(env.REDIS_URL, 'api', 'fail-fast');
    const eventsRedis = createRedis(env.REDIS_URL, 'api-events', 'blocking');
    const rateLimitRedis = createRedis(env.REDIS_URL, 'api-ratelimit', 'fail-fast');
    const queue = new BullMediaQueue(redis, eventsRedis);
    closers.push(
      () => queue.close(),
      () => redis.quit(),
      () => eventsRedis.quit(),
      () => rateLimitRedis.quit(),
      () => prisma.$disconnect(),
    );
    deps = {
      mediaDownloader: {
        service: new MediaDownloaderService({
          config,
          repository: new PrismaMediaJobRepository(prisma.mediaDownloadJob),
          queue,
          state: new RedisMediaStateStore(redis),
          storage: new LocalMediaStorage(config.storagePath),
          logger,
        }),
        rateLimit: { inspect: config.rateLimitInspect, jobs: config.rateLimitJobs, windowMs: config.rateLimitWindowMs },
        rateLimitRedis,
      },
    };
  }

  const app = await buildApp({ loggerInstance: logger }, deps);
  app.log.info({ mediaDownloader: deps.mediaDownloader !== undefined }, 'media downloader configuration');

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down Fastify server');
    await app.close();
    await Promise.allSettled(closers.map((close) => close()));
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.HOST, port: env.PORT });
}

main().catch((err: unknown) => {
  console.error('Failed to start @utilix/backend:', err);
  process.exit(1);
});
