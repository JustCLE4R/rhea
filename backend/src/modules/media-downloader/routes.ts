import {
  createMediaJobRequestSchema,
  inspectMediaRequestSchema,
  MEDIA_DOWNLOADER_BASE,
  MEDIA_JOB_TOKEN_HEADER,
  type MediaDownloaderHealth,
  type MediaPlatformsResponse,
} from '@utilix/shared';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { MediaError } from './errors';
import { contentDisposition, parseRange } from './files';
import { listPlatforms } from './platforms';
import { clientKeyFor, type MediaDownloaderService } from './service';

export interface MediaDownloaderRouteOptions {
  /** Null when MEDIA_DOWNLOADER_ENABLED=false: only /platforms and /health respond. */
  service: MediaDownloaderService | null;
  rateLimit: { inspect: number; jobs: number; windowMs: number } | null;
}

const jobParamsSchema = z.object({ jobId: z.string().max(64) });
const fileQuerySchema = z.object({ token: z.string().max(128).optional() });

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new MediaError('INVALID_URL', parsed.error.issues[0]?.message ?? 'Invalid request body.');
  return parsed.data;
}

function jobIdFrom(params: unknown): string {
  const parsed = jobParamsSchema.safeParse(params);
  if (!parsed.success) throw new MediaError('JOB_NOT_FOUND');
  return parsed.data.jobId;
}

function headerToken(request: FastifyRequest): string | undefined {
  const value = request.headers[MEDIA_JOB_TOKEN_HEADER];
  return typeof value === 'string' ? value : undefined;
}

/** `/api/v1/media-downloader/*` — thin HTTP layer; all rules live in MediaDownloaderService. */
export const mediaDownloaderRoutes: FastifyPluginAsync<MediaDownloaderRouteOptions> = async (app, options) => {
  const { service, rateLimit } = options;
  const base = MEDIA_DOWNLOADER_BASE;

  const requireService = (): MediaDownloaderService => {
    if (!service) throw new MediaError('SERVICE_DISABLED');
    return service;
  };

  const limit = (max: number | undefined): { rateLimit?: { max: number; timeWindow: number } } =>
    rateLimit && max ? { rateLimit: { max, timeWindow: rateLimit.windowMs } } : {};

  app.get(`${base}/platforms`, async (): Promise<MediaPlatformsResponse> => ({
    platforms: listPlatforms(),
    otherSitesSupported: true,
  }));

  app.get(`${base}/health`, async (_request, reply): Promise<MediaDownloaderHealth> => {
    if (!service) return { status: 'disabled', queue: null, engine: null, timestamp: new Date().toISOString() };
    const health = await service.health();
    if (health.status !== 'ok') void reply.status(503);
    return health;
  });

  app.post(`${base}/inspect`, { bodyLimit: 4096, config: limit(rateLimit?.inspect) }, async (request) => {
    const svc = requireService();
    const { url } = parseBody(inspectMediaRequestSchema, request.body);
    return svc.inspect(url, clientKeyFor(request.ip));
  });

  // Same-origin thumbnail proxy (the CSP only allows `img-src 'self'`). `mediaId` is the
  // unguessable, short-lived handle from /inspect; the URL fetched is the one yt-dlp reported.
  app.get(`${base}/thumbnails/:mediaId`, { config: limit(rateLimit ? rateLimit.inspect * 6 : undefined) }, async (request, reply) => {
    const parsed = z.object({ mediaId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).safeParse(request.params);
    if (!parsed.success) throw new MediaError('INSPECTION_EXPIRED');
    const thumbnail = await requireService().getThumbnail(parsed.data.mediaId);
    void reply
      .header('content-type', thumbnail.contentType)
      .header('content-length', String(thumbnail.body.length))
      .header('cache-control', 'private, max-age=1800')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox");
    return reply.send(thumbnail.body);
  });

  app.post(`${base}/jobs`, { bodyLimit: 4096, config: limit(rateLimit?.jobs) }, async (request, reply) => {
    const svc = requireService();
    const parsed = createMediaJobRequestSchema.safeParse(request.body);
    if (!parsed.success) throw new MediaError('UNSUPPORTED_FORMAT', parsed.error.issues[0]?.message ?? 'Invalid request body.');
    const created = await svc.createJob(parsed.data, clientKeyFor(request.ip));
    void reply.status(202).header('cache-control', 'no-store');
    return created;
  });

  app.get(`${base}/jobs/:jobId`, async (request, reply) => {
    const jobId = jobIdFrom(request.params);
    void reply.header('cache-control', 'no-store');
    return requireService().getJob(jobId, headerToken(request));
  });

  app.get(`${base}/jobs/:jobId/file`, async (request, reply) => {
    const jobId = jobIdFrom(request.params);
    const token = fileQuerySchema.safeParse(request.query).data?.token;
    const file = await requireService().getFile(jobId, headerToken(request) ?? token);

    const range = parseRange(request.headers.range, file.sizeBytes);
    void reply
      .header('content-type', file.mimeType)
      .header('content-disposition', contentDisposition(file.fileName))
      .header('accept-ranges', 'bytes')
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .header('referrer-policy', 'no-referrer');

    if (range === 'invalid') {
      void reply.status(416).header('content-range', `bytes */${file.sizeBytes}`);
      return reply.send();
    }
    if (range) {
      void reply
        .status(206)
        .header('content-range', `bytes ${range.start}-${range.end}/${file.sizeBytes}`)
        .header('content-length', String(range.end - range.start + 1));
      // Fastify destroys the stream if the client disconnects mid-transfer.
      return reply.send(file.open(range));
    }
    void reply.header('content-length', String(file.sizeBytes));
    return reply.send(file.open());
  });

  app.delete(`${base}/jobs/:jobId`, async (request, reply) => {
    const jobId = jobIdFrom(request.params);
    void reply.header('cache-control', 'no-store');
    return requireService().cancelOrDelete(jobId, headerToken(request));
  });
};
