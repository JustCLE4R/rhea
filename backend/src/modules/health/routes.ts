import type { HealthResponse, HelloResponse } from '@utilix/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const helloQuerySchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
});

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async (): Promise<HealthResponse> => ({
    status: 'ok',
    service: '@utilix/backend',
    timestamp: new Date().toISOString(),
  }));

  app.get('/hello', async (request, reply): Promise<HelloResponse | undefined> => {
    const parsed = helloQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? 'Invalid query parameters.';
      await reply.status(400).type('application/problem+json').send({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: firstIssue,
        instance: request.url,
        requestId: request.id,
      });
      return undefined;
    }

    const target = parsed.data.name ?? 'World';
    return {
      message: `Hello, ${target}! Utilix backend is running (watch-test).`,
      service: '@utilix/backend',
      timestamp: new Date().toISOString(),
    };
  });
};
