import { z } from 'zod';

/** Base path for the future same-origin backend (Phase 4+). Never use a separate subdomain. */
export const API_BASE_PATH = '/api/v1';

/**
 * RFC 9457 "Problem Details" error body returned by the future Fastify API.
 * The frontend parses errors with this schema so both sides share one contract.
 */
export const problemDetailsSchema = z.object({
  type: z.string().default('about:blank'),
  title: z.string(),
  status: z.number().int().min(100).max(599),
  detail: z.string().optional(),
  instance: z.string().optional(),
  requestId: z.string().optional(),
  /** Machine-readable error code (RFC 9457 extension member), e.g. `MEDIA_PRIVATE`. */
  code: z.string().optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

/** Liveness response returned by `GET /api/v1/health`. */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** Starter greeting response returned by `GET /api/v1/hello`. */
export const helloResponseSchema = z.object({
  message: z.string(),
  service: z.string(),
  timestamp: z.string(),
});
export type HelloResponse = z.infer<typeof helloResponseSchema>;
