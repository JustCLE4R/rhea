import { buildApp, type AppDependencies } from './app';
import { parseEnv } from './config/env';
import { createLogger } from './infra/logger';
import { createPrismaClient, type PrismaClient } from './infra/prisma';
import { createRedis } from './infra/redis';
import { mediaConfigFromEnv } from './modules/media-downloader/config';
import { BullMediaQueue, RedisMediaStateStore } from './modules/media-downloader/queue';
import { PrismaMediaJobRepository } from './modules/media-downloader/repository';
import { MediaDownloaderService } from './modules/media-downloader/service';
import { LocalMediaStorage } from './modules/media-downloader/storage';
import { PrismaShortLinkRepository } from './modules/url-shortener/repository';
import { UrlShortenerService } from './modules/url-shortener/service';

async function main(): Promise<void> {
  const env = parseEnv();
  const logger = createLogger(env.LOG_LEVEL, 'api');
  const closers: (() => Promise<unknown>)[] = [];
  const deps: AppDependencies = {};

  // One Prisma client and one rate-limit Redis connection shared by every enabled module.
  let prisma: PrismaClient | null = null;
  const getPrisma = (databaseUrl: string): PrismaClient => {
    if (!prisma) {
      const client = createPrismaClient(databaseUrl, env.DATABASE_CONNECTION_LIMIT);
      closers.push(() => client.$disconnect());
      prisma = client;
    }
    return prisma;
  };
  const mediaEnabled = env.MEDIA_DOWNLOADER_ENABLED && env.DATABASE_URL && env.REDIS_URL;
  const shortenerEnabled = env.URL_SHORTENER_ENABLED && env.DATABASE_URL;
  if ((mediaEnabled || shortenerEnabled) && env.REDIS_URL) {
    const rateLimitRedis = createRedis(env.REDIS_URL, 'api-ratelimit', 'fail-fast');
    closers.push(() => rateLimitRedis.quit());
    deps.rateLimitRedis = rateLimitRedis;
  }

  if (mediaEnabled && env.DATABASE_URL && env.REDIS_URL) {
    const config = mediaConfigFromEnv(env);
    const redis = createRedis(env.REDIS_URL, 'api', 'fail-fast');
    const eventsRedis = createRedis(env.REDIS_URL, 'api-events', 'blocking');
    const queue = new BullMediaQueue(redis, eventsRedis);
    closers.push(
      () => queue.close(),
      () => redis.quit(),
      () => eventsRedis.quit(),
    );
    deps.mediaDownloader = {
      service: new MediaDownloaderService({
        config,
        repository: new PrismaMediaJobRepository(getPrisma(env.DATABASE_URL).mediaDownloadJob),
        queue,
        state: new RedisMediaStateStore(redis),
        storage: new LocalMediaStorage(config.storagePath),
        logger,
      }),
      rateLimit: { inspect: config.rateLimitInspect, jobs: config.rateLimitJobs, windowMs: config.rateLimitWindowMs },
    };
  }

  if (shortenerEnabled && env.DATABASE_URL) {
    deps.urlShortener = {
      service: new UrlShortenerService({
        repository: new PrismaShortLinkRepository(getPrisma(env.DATABASE_URL).shortLink),
        siteHosts: env.URL_SHORTENER_SITE_HOSTS,
        logger,
      }),
      rateLimit: {
        create: env.URL_SHORTENER_RATE_LIMIT_CREATE,
        manage: env.URL_SHORTENER_RATE_LIMIT_MANAGE,
        redirect: env.URL_SHORTENER_RATE_LIMIT_REDIRECT,
        windowMs: env.URL_SHORTENER_RATE_LIMIT_WINDOW_SECONDS * 1000,
      },
    };
  }

  const app = await buildApp({ loggerInstance: logger }, deps);
  app.log.info(
    { mediaDownloader: deps.mediaDownloader !== undefined, urlShortener: deps.urlShortener !== undefined },
    'feature configuration',
  );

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
  console.error('Failed to start @rhea/backend:', err);
  process.exit(1);
});
