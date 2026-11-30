import { pino, stdSerializers, type Logger } from 'pino';

/**
 * Structured JSON logger shared by the API (as Fastify's `loggerInstance`) and the worker.
 * Secrets never reach the logs: job tokens/cookies are removed, and request URLs are logged
 * without their query string (file links carry `?token=`; media URLs can carry secrets).
 */
export function createLogger(level: string, service: 'api' | 'worker'): Logger {
  return pino({
    level,
    base: { service: `utilix-${service}` },
    redact: {
      paths: ['req.headers["x-job-token"]', 'req.headers.authorization', 'req.headers.cookie', 'accessToken', '*.accessToken'],
      remove: true,
    },
    serializers: {
      req: (req: { method?: string; url?: string; id?: string }) => ({
        method: req.method,
        url: typeof req.url === 'string' ? req.url.split('?')[0] : undefined,
        id: req.id,
      }),
      err: stdSerializers.err,
    },
  });
}
