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
import { DuplicateCodeError, type ShortLinkRecord, type ShortLinkRepository } from './repository';
import { validateShortLinkTarget } from './target-guard';

export interface UrlShortenerServiceDeps {
  repository: ShortLinkRepository;
  /** Hosts serving `/s/*`; targets there are redirect loops. The request Host is added per call. */
  siteHosts: readonly string[];
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  resolver?: Resolver;
  now?: () => Date;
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

export class UrlShortenerService {
  private readonly deps: UrlShortenerServiceDeps;

  constructor(deps: UrlShortenerServiceDeps) {
    this.deps = deps;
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

  /** Public redirect lookup: returns the target and counts the click, or throws 404/410. */
  async resolveRedirect(rawCode: string): Promise<string> {
    const code = normalizeCode(rawCode);
    if (!code) throw new ShortenerError('LINK_NOT_FOUND');
    const link = await this.deps.repository.findByCode(code);
    if (!link) throw new ShortenerError('LINK_NOT_FOUND');
    if (this.isExpired(link)) throw new ShortenerError('LINK_EXPIRED');
    await this.deps.repository.incrementClicks(code);
    return link.targetUrl;
  }
}
