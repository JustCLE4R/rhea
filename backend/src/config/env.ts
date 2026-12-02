import { z } from 'zod';

const bool = (fallback: boolean) => z.stringbool().default(fallback);
const int = (fallback: number, min: number, max: number) => z.coerce.number().int().min(min).max(max).default(fallback);
const optionalPath = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .default(null);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    /** `mysql://tools_user:<password>@host.docker.internal:3306/tools_db` — never the `minecraft` DB. */
    DATABASE_URL: z.string().trim().optional(),
    DATABASE_CONNECTION_LIMIT: int(5, 1, 50),
    /** `redis://redis:6379` inside Compose. */
    REDIS_URL: z.string().trim().optional(),

    // --- Media Downloader -------------------------------------------------------------------------
    MEDIA_DOWNLOADER_ENABLED: bool(false),
    MEDIA_DOWNLOADER_STORAGE_PATH: z.string().trim().min(1).default('/data/tmp/media-downloader'),
    MEDIA_DOWNLOADER_YTDLP_PATH: z.string().trim().min(1).default('/opt/yt-dlp/bin/yt-dlp'),
    /** Empty disables ffmpeg: merged/converted formats are then reported as not downloadable. */
    MEDIA_DOWNLOADER_FFMPEG_PATH: optionalPath,
    /** Deno binary for yt-dlp's YouTube JS challenges (EJS). Empty = no JS runtime (degraded YouTube). */
    MEDIA_DOWNLOADER_DENO_PATH: optionalPath,
    MEDIA_DOWNLOADER_MAX_FILE_SIZE_MB: int(1024, 1, 51_200),
    MEDIA_DOWNLOADER_MAX_DURATION_SECONDS: int(4 * 3600, 1, 86_400),
    /** Worker concurrency for download jobs. */
    MEDIA_DOWNLOADER_MAX_CONCURRENT_JOBS: int(2, 1, 16),
    /** Max waiting (not yet started) download jobs before new ones get QUEUE_FULL. */
    MEDIA_DOWNLOADER_MAX_QUEUED_JOBS: int(10, 1, 500),
    /** Max non-finished jobs per client (IP). */
    MEDIA_DOWNLOADER_MAX_JOBS_PER_CLIENT: int(2, 1, 50),
    MEDIA_DOWNLOADER_INSPECT_CONCURRENCY: int(2, 1, 16),
    MEDIA_DOWNLOADER_INSPECT_TIMEOUT_SECONDS: int(60, 5, 600),
    MEDIA_DOWNLOADER_JOB_TIMEOUT_SECONDS: int(1800, 30, 6 * 3600),
    /** How long an inspection (`mediaId`) stays usable for creating jobs. */
    MEDIA_DOWNLOADER_INSPECTION_TTL_MINUTES: int(30, 1, 1440),
    /** How long a finished file stays downloadable. */
    MEDIA_DOWNLOADER_FILE_TTL_MINUTES: int(60, 1, 7 * 1440),
    MEDIA_DOWNLOADER_CLEANUP_INTERVAL_MINUTES: int(15, 1, 1440),
    /** Job rows are deleted this long after they finish (files are deleted at FILE_TTL). */
    MEDIA_DOWNLOADER_JOB_RETENTION_DAYS: int(7, 1, 365),
    /** Total disk budget for media-downloader files. */
    MEDIA_DOWNLOADER_STORAGE_MAX_MB: int(10_240, 100, 1_048_576),
    /** Refuse to start a job when free disk space would drop below this. */
    MEDIA_DOWNLOADER_MIN_FREE_DISK_MB: int(2048, 0, 1_048_576),
    /** Requests per window per IP for POST /inspect. */
    MEDIA_DOWNLOADER_RATE_LIMIT_INSPECT: int(10, 1, 10_000),
    /** Requests per window per IP for POST /jobs. */
    MEDIA_DOWNLOADER_RATE_LIMIT_JOBS: int(5, 1, 10_000),
    MEDIA_DOWNLOADER_RATE_LIMIT_WINDOW_SECONDS: int(60, 1, 86_400),
    /** Ports the egress proxy lets yt-dlp connect to. */
    MEDIA_DOWNLOADER_EGRESS_PORTS: z
      .string()
      .default('80,443')
      .transform((value, ctx) => {
        const ports = value
          .split(',')
          .map((p) => Number(p.trim()))
          .filter((p) => p !== 0);
        if (ports.length === 0 || ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) {
          ctx.addIssue({ code: 'custom', message: 'MEDIA_DOWNLOADER_EGRESS_PORTS must be a comma list of ports.' });
          return z.NEVER;
        }
        return ports;
      }),

    // --- URL Shortener (`/api/v1/url-shortener/*` + public `/s/:code`) ----------------------------
    URL_SHORTENER_ENABLED: bool(false),
    /** Hosts that serve `/s/*` (comma list). Targets on these hosts under `/s/` are redirect loops. */
    URL_SHORTENER_SITE_HOSTS: z
      .string()
      .default('tools.yudistira.dev')
      .transform((value) =>
        value
          .split(',')
          .map((h) => h.trim().toLowerCase().replace(/\.$/, ''))
          .filter((h) => h !== ''),
      ),
    /** Link creations per window per IP. */
    URL_SHORTENER_RATE_LIMIT_CREATE: int(10, 1, 10_000),
    /** Stats/delete requests per window per IP. */
    URL_SHORTENER_RATE_LIMIT_MANAGE: int(30, 1, 10_000),
    /** `/s/:code` redirects per window per IP (slows down code enumeration). */
    URL_SHORTENER_RATE_LIMIT_REDIRECT: int(120, 1, 100_000),
    URL_SHORTENER_RATE_LIMIT_WINDOW_SECONDS: int(60, 1, 86_400),
  })
  .superRefine((env, ctx) => {
    if (env.URL_SHORTENER_ENABLED) {
      if (!env.DATABASE_URL) {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL is required when URL_SHORTENER_ENABLED=true.' });
      } else if (/\/minecraft(\?|$)/i.test(env.DATABASE_URL)) {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL must never point at the minecraft database.' });
      }
    }
    if (!env.MEDIA_DOWNLOADER_ENABLED) return;
    if (!env.DATABASE_URL) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL is required when MEDIA_DOWNLOADER_ENABLED=true.' });
    } else if (/\/minecraft(\?|$)/i.test(env.DATABASE_URL)) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL must never point at the minecraft database.' });
    }
    if (!env.REDIS_URL) {
      ctx.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'REDIS_URL is required when MEDIA_DOWNLOADER_ENABLED=true.' });
    }
  });

export type BackendEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): BackendEnv {
  return envSchema.parse(raw);
}
