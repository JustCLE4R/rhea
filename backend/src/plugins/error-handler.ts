import type { ProblemDetails } from '@utilix/shared';
import type { FastifyInstance } from 'fastify';

const STATUS_TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

/**
 * Installs RFC 9457 (`application/problem+json`) error and 404 handlers.
 * Never leaks stack traces, file paths, or internal diagnostics on 5xx responses.
 */
export function registerProblemDetailsHandlers(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: `Route ${request.method} ${request.url} does not exist.`,
      instance: request.url,
      requestId: request.id,
    };
    void reply.status(404).type('application/problem+json').send(problem);
  });

  app.setErrorHandler((error, request, reply) => {
    const rawStatus =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? Number((error as { statusCode?: unknown }).statusCode)
        : 500;
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;

    if (status >= 500) {
      request.log.error({ err: error }, 'Unhandled server error');
    }

    const message = error instanceof Error ? error.message : 'Unexpected error';
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: STATUS_TITLES[status] ?? 'Error',
      status,
      detail: status >= 500 ? 'An unexpected internal error occurred.' : message,
      instance: request.url,
      requestId: request.id,
    };

    void reply.status(status).type('application/problem+json').send(problem);
  });
}
