import { z } from 'zod';

/**
 * Background job contract for Phase 5 (BullMQ workers). Defined now so the
 * frontend and the future API share a single source of truth.
 */
export const jobStatusSchema = z.enum(['queued', 'active', 'completed', 'failed', 'expired']);

export type JobStatus = z.infer<typeof jobStatusSchema>;

export const jobSchema = z.object({
  id: z.string().min(1),
  toolId: z.string().min(1),
  status: jobStatusSchema,
  progress: z.number().min(0).max(100),
  errorMessage: z.string().nullable().optional(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable().optional(),
});

export type Job = z.infer<typeof jobSchema>;

/** Response body of `POST /api/v1/jobs` (202 Accepted). */
export const enqueueJobResponseSchema = z.object({
  jobId: z.string().min(1),
});

export type EnqueueJobResponse = z.infer<typeof enqueueJobResponseSchema>;
