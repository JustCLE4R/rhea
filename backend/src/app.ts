import rateLimit from '@fastify/rate-limit';
import { API_BASE_PATH } from '@utilix/shared';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Redis } from 'ioredis';
import { healthRoutes } from './modules/health/routes';
import { MediaError } from './modules/media-downloader/errors';
import { mediaDownloaderRoutes } from './modules/media-downloader/routes';
import type { MediaDownloaderService } from './modules/media-downloader/service';
import { registerProblemDetailsHandlers } from './plugins/error-handler';

export interface AppDependencies {
  mediaDownloader?: {
    /** Null = feature disabled (routes answer 503 SERVICE_DISABLED). */
    service: MediaDownloaderService | null;
    rateLimit?: { inspect: number; jobs: number; windowMs: number } | null;
    /** Shared rate-limit counters across API instances; in-memory when omitted. */
    rateLimitRedis?: Redis;
  };
}

export async function buildApp(options: FastifyServerOptions = {}, deps: AppDependencies = {}): Promise<FastifyInstance> {
  const app = Fastify({
    // Behind the nginx gateway, which overwrites X-Forwarded-For with the real client IP.
    trustProxy: true,
    bodyLimit: 64 * 1024,
    ...options,
  });

  registerProblemDetailsHandlers(app);

  const media = deps.mediaDownloader;
  const limits = media?.rateLimit ?? null;
  if (limits) {
    await app.register(rateLimit, {
      global: false,
      redis: media?.rateLimitRedis,
      nameSpace: 'utilix-rl:',
      keyGenerator: (request) => request.ip,
      errorResponseBuilder: (_request, context) =>
        new MediaError('RATE_LIMITED', undefined, { 'retry-after': String(Math.ceil(context.ttl / 1000)) }),
    });
  }

  await app.register(healthRoutes, { prefix: API_BASE_PATH });
  await app.register(mediaDownloaderRoutes, {
    prefix: API_BASE_PATH,
    service: media?.service ?? null,
    rateLimit: limits,
  });

  return app;
}
