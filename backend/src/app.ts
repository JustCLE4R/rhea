import rateLimit from '@fastify/rate-limit';
import { API_BASE_PATH } from '@rhea/shared';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Redis } from 'ioredis';
import { healthRoutes } from './modules/health/routes';
import { mediaDownloaderRoutes } from './modules/media-downloader/routes';
import type { MediaDownloaderService } from './modules/media-downloader/service';
import { type UrlShortenerRateLimits, shortLinkRedirectRoutes, urlShortenerRoutes } from './modules/url-shortener/routes';
import type { UrlShortenerService } from './modules/url-shortener/service';
import { HttpProblem, registerProblemDetailsHandlers } from './plugins/error-handler';

export interface AppDependencies {
  mediaDownloader?: {
    /** Null = feature disabled (routes answer 503 SERVICE_DISABLED). */
    service: MediaDownloaderService | null;
    rateLimit?: { inspect: number; jobs: number; windowMs: number } | null;
  };
  urlShortener?: {
    /** Null = feature disabled (routes answer 503 SERVICE_DISABLED). */
    service: UrlShortenerService | null;
    rateLimit?: UrlShortenerRateLimits | null;
  };
  /** Shared rate-limit counters across API instances; in-memory when omitted. */
  rateLimitRedis?: Redis;
}

export async function buildApp(options: FastifyServerOptions = {}, deps: AppDependencies = {}): Promise<FastifyInstance> {
  const app = Fastify({
    // Behind the nginx gateway, which overwrites X-Forwarded-For with the real client IP.
    trustProxy: true,
    bodyLimit: 64 * 1024,
    ...options,
  });

  registerProblemDetailsHandlers(app);

  const mediaLimits = deps.mediaDownloader?.rateLimit ?? null;
  const shortenerLimits = deps.urlShortener?.rateLimit ?? null;
  if (mediaLimits || shortenerLimits) {
    // Opt-in per route via `config.rateLimit` (global: false).
    await app.register(rateLimit, {
      global: false,
      redis: deps.rateLimitRedis,
      nameSpace: 'rhea-rl:',
      keyGenerator: (request) => request.ip,
      errorResponseBuilder: (_request, context) =>
        new HttpProblem(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.', {
          'retry-after': String(Math.ceil(context.ttl / 1000)),
        }),
    });
  }

  await app.register(healthRoutes, { prefix: API_BASE_PATH });
  await app.register(mediaDownloaderRoutes, {
    prefix: API_BASE_PATH,
    service: deps.mediaDownloader?.service ?? null,
    rateLimit: mediaLimits,
  });
  const shortener = { service: deps.urlShortener?.service ?? null, rateLimit: shortenerLimits };
  await app.register(urlShortenerRoutes, { prefix: API_BASE_PATH, ...shortener });
  await app.register(shortLinkRedirectRoutes, shortener);

  return app;
}
