import { Redis } from 'ioredis';

/**
 * ioredis connections for BullMQ.
 * - `blocking` (workers, QueueEvents): `maxRetriesPerRequest: null`, as BullMQ requires for
 *   blocking commands; commands wait for Redis to come back.
 * - `fail-fast` (API producers): commands error quickly when Redis is down, so HTTP requests
 *   answer 503 instead of hanging.
 */
export function createRedis(redisUrl: string, name: string, mode: 'blocking' | 'fail-fast' = 'blocking'): Redis {
  return new Redis(redisUrl, {
    connectionName: `utilix-${name}`,
    maxRetriesPerRequest: mode === 'blocking' ? null : 1,
    enableOfflineQueue: mode === 'blocking',
    connectTimeout: 5_000,
  });
}
