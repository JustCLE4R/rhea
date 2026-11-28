import { API_BASE_PATH, problemDetailsSchema, type ProblemDetails } from '@utilix/shared';
import type { z } from 'zod';

/**
 * Phase 4+ placeholder. Server-backed tools (`executionMode: 'server-sync' | 'server-async'`)
 * will call the same-origin API through this helper. Nothing uses it in Phase 1.
 */
export class ApiError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
    this.problem = problem;
  }
}

export async function apiFetch<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_PATH}${path.startsWith('/') ? path : `/${path}`}`, {
    credentials: 'same-origin',
    ...init,
    headers: { Accept: 'application/json', ...init.headers },
  });

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = problemDetailsSchema.safeParse(body);
    throw new ApiError(
      parsed.success
        ? parsed.data
        : { type: 'about:blank', title: response.statusText || 'Request failed', status: response.status },
    );
  }

  return schema.parse(body);
}
