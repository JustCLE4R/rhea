import type { ProblemDetails } from '@utilix/shared';
import type { FastifyInstance } from 'fastify';

const STATUS_TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  416: 'Range Not Satisfiable',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  507: 'Insufficient Storage',
};

/**
 * An error whose message is safe to show to clients, with a machine-readable `code`
 * (RFC 9457 extension member). Throw it from routes/services; the handler formats it.
 */
export class HttpProblem extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly headers: Readonly<Record<string, string>>;

  constructor(statusCode: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.name = 'HttpProblem';
    this.statusCode = statusCode;
    this.code = code;
    this.headers = headers;
  }
}

/**
 * Installs RFC 9457 (`application/problem+json`) error and 404 handlers.
 * Never leaks stack traces, file paths, or internal diagnostics: unexpected 5xx errors get a
 * generic detail, and only `HttpProblem` messages (written by us) reach the client verbatim.
 */
export function registerProblemDetailsHandlers(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: `Route ${request.method} ${request.url.split('?')[0] ?? ''} does not exist.`,
      instance: request.url.split('?')[0],
      requestId: request.id,
    };
    void reply.status(404).type('application/problem+json').send(problem);
  });

  app.setErrorHandler((error, request, reply) => {
    const instance = request.url.split('?')[0];

    if (error instanceof HttpProblem) {
      if (error.statusCode >= 500) request.log.warn({ code: error.code, detail: error.message }, 'Request failed');
      const problem: ProblemDetails = {
        type: 'about:blank',
        title: STATUS_TITLES[error.statusCode] ?? 'Error',
        status: error.statusCode,
        detail: error.message,
        instance,
        requestId: request.id,
        code: error.code,
      };
      void reply.headers(error.headers).status(error.statusCode).type('application/problem+json').send(problem);
      return;
    }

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
      instance,
      requestId: request.id,
    };

    void reply.status(status).type('application/problem+json').send(problem);
  });
}
