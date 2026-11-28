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
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
