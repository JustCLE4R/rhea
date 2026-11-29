import { buildApp } from './app';
import { parseEnv } from './config/env';

async function main(): Promise<void> {
  const env = parseEnv();
  const app = await buildApp({
    logger: { level: env.LOG_LEVEL },
  });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down Fastify server');
    await app.close();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.HOST, port: env.PORT });
}

main().catch((err: unknown) => {
  console.error('Failed to start @utilix/backend:', err);
  process.exit(1);
});
