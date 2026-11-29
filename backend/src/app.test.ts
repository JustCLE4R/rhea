import {
  API_BASE_PATH,
  healthResponseSchema,
  helloResponseSchema,
  problemDetailsSchema,
} from '@utilix/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { parseEnv } from './config/env';

describe('@utilix/backend starter API', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns Hello World from GET /api/v1/hello and accepts an optional ?name= greeting', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `${API_BASE_PATH}/hello`,
    });
    expect(res.statusCode).toBe(200);
    const body = helloResponseSchema.parse(res.json());
    expect(body.message).toBe('Hello, World! Utilix backend is running.');
    expect(body.service).toBe('@utilix/backend');

    const custom = await app.inject({
      method: 'GET',
      url: `${API_BASE_PATH}/hello?name=Utilix`,
    });
    expect(custom.statusCode).toBe(200);
    expect(helloResponseSchema.parse(custom.json()).message).toBe(
      'Hello, Utilix! Utilix backend is running.',
    );
  });

  it('rejects overly long ?name= query with an RFC 9457 400 Problem Details payload', async () => {
    const tooLong = 'x'.repeat(80);
    const res = await app.inject({
      method: 'GET',
      url: `${API_BASE_PATH}/hello?name=${tooLong}`,
    });
    expect(res.statusCode).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    const problem = problemDetailsSchema.parse(res.json());
    expect(problem.status).toBe(400);
  });

  it('returns liveness status from GET /api/v1/health', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `${API_BASE_PATH}/health`,
    });
    expect(res.statusCode).toBe(200);
    const body = healthResponseSchema.parse(res.json());
    expect(body.status).toBe('ok');
  });

  it('returns RFC 9457 404 Problem Details for unknown routes', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `${API_BASE_PATH}/does-not-exist`,
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    const problem = problemDetailsSchema.parse(res.json());
    expect(problem.status).toBe(404);
    expect(problem.title).toBe('Not Found');
  });

  it('parses environment variables with safe defaults', () => {
    const parsed = parseEnv({});
    expect(parsed.HOST).toBe('127.0.0.1');
    expect(parsed.PORT).toBe(3000);
  });
});
