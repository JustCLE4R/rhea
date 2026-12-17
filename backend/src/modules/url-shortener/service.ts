import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  type CreateShortLinkInput,
  type CreateShortLinkResponse,
  SHORT_CODE_ALPHABET,
  SHORT_CODE_LENGTH,
  SHORT_CODE_PATTERN,
  SHORT_LINK_EXPIRY_MS,
  SHORT_LINK_PATH_PREFIX,
  type ShortLink,
} from '@rhea/shared';
import type { Logger } from 'pino';
import type { Resolver } from '../../infra/net-guard';
import { ShortenerError } from './errors';
import { DEFAULT_PREVIEW_CONFIG, type PreviewImage, PreviewService, type PreviewView } from './preview';
import type { ScreenshotService } from './screenshot/service';
import { DuplicateCodeError, type ShortLinkRecord, type ShortLinkRepository } from './repository';
import { validateShortLinkTarget } from './target-guard';

export interface UrlShortenerServiceDeps {
  repository: ShortLinkRepository;
  /** Hosts serving `/s/*`; targets there are redirect loops. The request Host is added per call. */
  siteHosts: readonly string[];
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  resolver?: Resolver;
  now?: () => Date;
  /** The link preview (page fetch + cache). Defaults to one with outbound fetching off. */
  previews?: PreviewService;
  /** Screenshots of destinations (Batch 4.9). Absent = the page behaves exactly as in Batch 4.8. */
  screenshots?: ScreenshotService;
  /** Injectable for tests; defaults to a CSPRNG code generator. */
  generateCode?: () => string;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const MAX_CODE_ATTEMPTS = 5;
const OWNER_TOKEN_MAX_LENGTH = 128;

export function clientKeyFor(ip: string): string {
  return sha256(`url-shortener:${ip}`);
}

/** CSPRNG code from the look-alike-free alphabet (`randomInt` is rejection-sampled, so unbiased). */
export function randomShortCode(length = SHORT_CODE_LENGTH): string {
  let code = '';
  for (let i = 0; i < length; i += 1) code += SHORT_CODE_ALPHABET[randomInt(SHORT_CODE_ALPHABET.length)];
  return code;
}

/** Normalizes a code from a URL path segment; null when it cannot be a valid code. */
export function normalizeCode(raw: string): string | null {
  const code = raw.trim().toLowerCase();
  return SHORT_CODE_PATTERN.test(code) ? code : null;
}

/** The `User-Agent` the preview fetch sends: plainly a bot, naming Rhea and the site. */
export function previewUserAgent(siteHost: string | undefined): string {
  return `RheaLinkPreview/1.0 (+https://${siteHost ?? 'tools.yudistira.dev'})`;
}

/** The preview service wired the way production uses it: the guard is the creation-time target check, run again at visit time. */
export function createPreviewService(options: {
  fetchEnabled: boolean;
  siteHosts: readonly string[];
  resolver?: Resolver;
  fetchOptions?: ConstructorParameters<typeof PreviewService>[0]['fetchOptions'];
  config?: Partial<ConstructorParameters<typeof PreviewService>[0]['config']>;
  now?: () => number;
  logger?: { warn(obj: object, msg: string): void };
}): PreviewService {
  const { siteHosts, resolver } = options;
  return new PreviewService({
    config: { ...DEFAULT_PREVIEW_CONFIG, fetchEnabled: options.fetchEnabled, userAgent: previewUserAgent(siteHosts[0]), ...options.config },
    guard: async (url) => {
      await validateShortLinkTarget(url, siteHosts, resolver);
    },
    ...(options.fetchOptions ? { fetchOptions: options.fetchOptions } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
}

export class UrlShortenerService {
  private readonly deps: UrlShortenerServiceDeps;
  private readonly previews: PreviewService;
  private readonly screenshots: ScreenshotService | null;
  /** Background work started by a request (queueing a screenshot); tests await it through `idle()`. */
  private readonly background = new Set<Promise<unknown>>();

  constructor(deps: UrlShortenerServiceDeps) {
    this.deps = deps;
    this.screenshots = deps.screenshots ?? null;
    this.previews = deps.previews ?? createPreviewService({ fetchEnabled: false, siteHosts: deps.siteHosts, ...(deps.resolver ? { resolver: deps.resolver } : {}) });
  }

  /** `https://<first site host>`: the absolute origin for chat-unfurl tags, never taken from a request's Host header. */
  get origin(): string | null {
    const host = this.deps.siteHosts[0];
    return host ? `https://${host}` : null;
  }

  private later(task: () => Promise<unknown>): void {
    const running = task().catch(() => undefined);
    this.background.add(running);
    void running.finally(() => this.background.delete(running));
  }

  /** Resolves when the background work a request started has finished (for tests). */
  async idle(): Promise<void> {
    while (this.background.size > 0) await Promise.all([...this.background]);
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private isExpired(link: ShortLinkRecord): boolean {
    return link.expiresAt !== null && link.expiresAt.getTime() <= this.now().getTime();
  }

  private toDto(link: ShortLinkRecord): ShortLink {
    return {
      code: link.code,
      shortPath: `${SHORT_LINK_PATH_PREFIX}${link.code}`,
      targetUrl: link.targetUrl,
      createdAt: link.createdAt.toISOString(),
      expiresAt: link.expiresAt?.toISOString() ?? null,
      clickCount: link.clickCount,
      previewCount: link.previewCount,
      expired: this.isExpired(link),
    };
  }

  async create(input: CreateShortLinkInput, context: { clientKey: string; requestHost?: string }): Promise<CreateShortLinkResponse> {
    const hosts = context.requestHost ? [...this.deps.siteHosts, context.requestHost.toLowerCase()] : this.deps.siteHosts;
    const targetUrl = await validateShortLinkTarget(input.url, hosts, this.deps.resolver);

    const ttl = SHORT_LINK_EXPIRY_MS[input.expiresIn];
    const expiresAt = ttl === null ? null : new Date(this.now().getTime() + ttl);
    const ownerToken = randomBytes(24).toString('base64url');
    const base = { targetUrl, ownerTokenHash: sha256(ownerToken), clientKey: context.clientKey, expiresAt };

    let record: ShortLinkRecord | null = null;
    if (input.alias !== undefined) {
      try {
        record = await this.deps.repository.create({ ...base, code: input.alias });
      } catch (err) {
        if (err instanceof DuplicateCodeError) throw new ShortenerError('ALIAS_TAKEN');
        throw err;
      }
    } else {
      const generate = this.deps.generateCode ?? randomShortCode;
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS && !record; attempt += 1) {
        try {
          record = await this.deps.repository.create({ ...base, code: generate() });
        } catch (err) {
          if (!(err instanceof DuplicateCodeError)) throw err;
        }
      }
      if (!record) {
        this.deps.logger.error('url-shortener: could not allocate a unique code');
        throw new ShortenerError('INTERNAL_ERROR', 'Could not allocate a short code. Please try again.');
      }
    }

    this.deps.logger.info({ code: record.code, custom: input.alias !== undefined, expiresIn: input.expiresIn }, 'short link created');
    // A first screenshot, taken in the background. Warming the preview first tells us whether it is a web page at all.
    const created = record.targetUrl;
    if (this.screenshots) {
      const screenshots = this.screenshots;
      this.later(async () => screenshots.request(created, await this.previews.get(created).catch(() => null)));
    }
    return { ...this.toDto(record), ownerToken };
  }

  /** Loads a link and checks its owner token. Unknown code and wrong token are indistinguishable (404). */
  private async authorize(rawCode: string, token: string | undefined): Promise<ShortLinkRecord> {
    const code = normalizeCode(rawCode);
    if (!code || !token || token.length > OWNER_TOKEN_MAX_LENGTH) throw new ShortenerError('LINK_NOT_FOUND');
    const link = await this.deps.repository.findByCode(code);
    const expected = Buffer.from(link?.ownerTokenHash ?? sha256('missing'), 'hex');
    const actual = Buffer.from(sha256(token), 'hex');
    if (!link || !timingSafeEqual(expected, actual)) throw new ShortenerError('LINK_NOT_FOUND');
    return link;
  }

  /** Owner view (includes expired links so the owner can still see stats and delete them). */
  async getForOwner(code: string, token: string | undefined): Promise<ShortLink> {
    return this.toDto(await this.authorize(code, token));
  }

  async delete(code: string, token: string | undefined): Promise<{ code: string; deleted: true }> {
    const link = await this.authorize(code, token);
    await this.deps.repository.deleteByCode(link.code);
    this.deps.logger.info({ code: link.code }, 'short link deleted by owner');
    return { code: link.code, deleted: true };
  }

  /** A live (existing, unexpired) link for a public route, or 404/410. */
  private async liveLink(rawCode: string): Promise<ShortLinkRecord> {
    const code = normalizeCode(rawCode);
    if (!code) throw new ShortenerError('LINK_NOT_FOUND');
    const link = await this.deps.repository.findByCode(code);
    if (!link) throw new ShortenerError('LINK_NOT_FOUND');
    if (this.isExpired(link)) throw new ShortenerError('LINK_EXPIRED');
    return link;
  }

  /** `GET /s/:code`: counts a preview and returns what the page shows. Never throws for a bad destination. */
  async getPreview(rawCode: string): Promise<{ code: string; view: PreviewView; screenshot: { takenAt: number } | null; now: number }> {
    const link = await this.liveLink(rawCode);
    await this.deps.repository.incrementPreviews(link.code);
    const view = await this.previews.get(link.targetUrl);
    const screenshots = this.screenshots;
    if (!screenshots) return { code: link.code, view, screenshot: null, now: this.now().getTime() };
    // Visitors see the previous screenshot while a stale or missing one is queued (D55 point 2).
    if (!view.blocked) this.later(() => screenshots.request(link.targetUrl, view));
    const record = view.blocked ? null : await screenshots.shown(link.targetUrl);
    return { code: link.code, view, screenshot: record ? { takenAt: record.takenAt } : null, now: this.now().getTime() };
  }

  /** `GET /s/:code/go`: counts a continue and returns the target, or refuses (403) when it is now blocked. */
  async resolveContinue(rawCode: string): Promise<string> {
    const link = await this.liveLink(rawCode);
    const blocked = await this.previews.blockedReason(link.targetUrl);
    if (blocked !== null) throw new ShortenerError('LINK_BLOCKED', blocked);
    await this.deps.repository.incrementClicks(link.code);
    return link.targetUrl;
  }

  /** `GET /s/:code/screenshot`: the stored screenshot (WebP), or null. Counts nothing. */
  async getScreenshot(rawCode: string): Promise<Buffer | null> {
    const link = await this.liveLink(rawCode);
    return this.screenshots ? this.screenshots.image(link.targetUrl) : null;
  }

  /** `GET /s/:code/image`: the proxied preview image, or null. Counts nothing. */
  async getPreviewImage(rawCode: string): Promise<PreviewImage | null> {
    const link = await this.liveLink(rawCode);
    return this.previews.getImage(link.targetUrl);
  }
}
