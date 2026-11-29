import { API_BASE_PATH } from '@utilix/shared';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { healthRoutes } from './modules/health/routes';
import { registerProblemDetailsHandlers } from './plugins/error-handler';

export async function buildApp(options: FastifyServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: true,
    ...options,
  });

  registerProblemDetailsHandlers(app);
  await app.register(healthRoutes, { prefix: API_BASE_PATH });

  return app;
}
