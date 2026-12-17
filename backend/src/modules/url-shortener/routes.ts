import {
  createShortLinkRequestSchema,
  SHORT_LINK_OWNER_TOKEN_HEADER,
  SHORT_LINK_PATH_PREFIX,
  URL_SHORTENER_BASE,
  type UrlShortenerHealth,
} from '@rhea/shared';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpProblem } from '../../plugins/error-handler';
import { renderShortLinkErrorPage, SHORT_LINK_PAGE_CSP } from './error-page';
import { ShortenerError } from './errors';
import { clientKeyFor, type UrlShortenerService } from './service';

export interface UrlShortenerRateLimits {
  create: number;
  manage: number;
  redirect: number;
  windowMs: number;
}

export interface UrlShortenerRouteOptions {
  /** Null when URL_SHORTENER_ENABLED=false: everything except /health answers 503 SERVICE_DISABLED. */
  service: UrlShortenerService | null;
  rateLimit: UrlShortenerRateLimits | null;
}

const codeParamsSchema = z.object({ code: z.string().max(64) });

function codeFrom(params: unknown): string {
  const parsed = codeParamsSchema.safeParse(params);
  if (!parsed.success) throw new ShortenerError('LINK_NOT_FOUND');
  return parsed.data.code;
}

function ownerToken(request: FastifyRequest): string | undefined {
  const value = request.headers[SHORT_LINK_OWNER_TOKEN_HEADER];
  return typeof value === 'string' ? value : undefined;
}

const limiter = (rateLimit: UrlShortenerRateLimits | null, max: number | undefined): { rateLimit?: { max: number; timeWindow: number } } =>
  rateLimit && max ? { rateLimit: { max, timeWindow: rateLimit.windowMs } } : {};

/**
 * `/api/v1/url-shortener/*` — link creation and owner management. Thin HTTP layer; rules live in
 * UrlShortenerService. Put these paths behind Cloudflare Access in production (docs/design/deployment.md §9).
 */
export const urlShortenerRoutes: FastifyPluginAsync<UrlShortenerRouteOptions> = async (app, options) => {
  const { service, rateLimit } = options;
  const base = URL_SHORTENER_BASE;

  const requireService = (): UrlShortenerService => {
    if (!service) throw new ShortenerError('SERVICE_DISABLED');
    return service;
  };

  app.get(`${base}/health`, async (_request, reply): Promise<UrlShortenerHealth> => {
    void reply.header('cache-control', 'no-store');
    return { status: service ? 'ok' : 'disabled', timestamp: new Date().toISOString() };
  });

  app.post(`${base}/links`, { bodyLimit: 8192, config: limiter(rateLimit, rateLimit?.create) }, async (request, reply) => {
    const svc = requireService();
    const parsed = createShortLinkRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      const code = field === 'alias' ? 'INVALID_ALIAS' : field === 'url' ? 'INVALID_URL' : 'INVALID_REQUEST';
      throw new ShortenerError(code, issue?.message);
    }
    const created = await svc.create(parsed.data, { clientKey: clientKeyFor(request.ip), requestHost: request.hostname });
    void reply.status(201).header('cache-control', 'no-store');
    return created;
  });

  app.get(`${base}/links/:code`, { config: limiter(rateLimit, rateLimit?.manage) }, async (request, reply) => {
    const code = codeFrom(request.params);
    void reply.header('cache-control', 'no-store');
    return requireService().getForOwner(code, ownerToken(request));
  });

  app.delete(`${base}/links/:code`, { config: limiter(rateLimit, rateLimit?.manage) }, async (request, reply) => {
    const code = codeFrom(request.params);
    void reply.header('cache-control', 'no-store');
    return requireService().delete(code, ownerToken(request));
  });
};

/**
 * Public redirector `GET /s/:code` (registered at the root, outside `/api`). 302 with no-store so
 * deletions and expiry take effect immediately, and `Referrer-Policy: no-referrer` so the page that
 * linked to the short URL is not leaked to the destination.
 */
export const shortLinkRedirectRoutes: FastifyPluginAsync<UrlShortenerRouteOptions> = async (app, options) => {
  const { service, rateLimit } = options;

  // Every /s/* response (redirects, errors, rate-limit rejections) gets these headers.
  app.addHook('onRequest', async (_request, reply) => {
    void reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .header('x-robots-tag', 'noindex, nofollow')
      .header('content-security-policy', SHORT_LINK_PAGE_CSP);
  });

  // Browsers get a themed HTML page; API clients (no `text/html` in Accept) fall through to the
  // global RFC 9457 problem+json handler. Scoped to this plugin only.
  app.setErrorHandler((error, request, reply) => {
    if (!acceptsHtml(request)) throw error;
    const problem = error instanceof HttpProblem ? error : null;
    if (!problem) request.log.error({ err: error }, 'Unhandled error on short link redirect');
    const status = problem?.statusCode ?? 500;
    const code = problem?.code ?? 'INTERNAL_ERROR';
    void reply
      .headers(problem?.headers ?? {})
      .status(status)
      .type('text/html; charset=utf-8')
      .send(renderShortLinkErrorPage({ status, code, path: request.url.split('?')[0] ?? SHORT_LINK_PATH_PREFIX }));
  });

  app.get(`${SHORT_LINK_PATH_PREFIX}:code`, { config: limiter(rateLimit, rateLimit?.redirect) }, async (request, reply) => {
    if (!service) throw new ShortenerError('SERVICE_DISABLED');
    const target = await service.resolveRedirect(codeFrom(request.params));
    return reply.redirect(target, 302);
  });

  // `/s/` and deeper paths (`/s/a/b`) are never valid codes: same 404 page instead of the generic one.
  app.get(`${SHORT_LINK_PATH_PREFIX}*`, { config: limiter(rateLimit, rateLimit?.redirect) }, async () => {
    throw new ShortenerError('LINK_NOT_FOUND');
  });
};

function acceptsHtml(request: FastifyRequest): boolean {
  const accept = request.headers.accept ?? '';
  return /\btext\/html\b/i.test(accept);
}
