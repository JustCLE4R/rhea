export interface ShortLinkRecord {
  id: number;
  code: string;
  targetUrl: string;
  ownerTokenHash: string;
  clientKey: string;
  /** Visitors who pressed Continue (`/s/:code/go`). */
  clickCount: number;
  /** Opens of the preview page (`/s/:code`). */
  previewCount: number;
  createdAt: Date;
  expiresAt: Date | null;
}

export type NewShortLink = Pick<ShortLinkRecord, 'code' | 'targetUrl' | 'ownerTokenHash' | 'clientKey' | 'expiresAt'>;

/** Thrown by `create` when the code already exists (unique index), so callers can retry or 409. */
export class DuplicateCodeError extends Error {
  constructor(code: string) {
    super(`Short code "${code}" already exists.`);
    this.name = 'DuplicateCodeError';
  }
}

/** Persistence port for short links. */
export interface ShortLinkRepository {
  create(link: NewShortLink): Promise<ShortLinkRecord>;
  findByCode(code: string): Promise<ShortLinkRecord | null>;
  /** Atomic `clickCount = clickCount + 1` (SQL-level). No-op if the link was deleted meanwhile. */
  incrementClicks(code: string): Promise<void>;
  /** Atomic `previewCount = previewCount + 1`, like `incrementClicks`. */
  incrementPreviews(code: string): Promise<void>;
  /** Returns true if a row was deleted. */
  deleteByCode(code: string): Promise<boolean>;
}

// -------------------------------------------------------------------------------------------------
// Prisma implementation (MySQL `tools_db`)
// -------------------------------------------------------------------------------------------------

/** Minimal structural type of the generated `prisma.shortLink` delegate (keeps this file testable). */
interface PrismaShortLinkDelegate {
  create(args: { data: Record<string, unknown> }): Promise<Record<string, unknown>>;
  findUnique(args: { where: { code: string } }): Promise<Record<string, unknown> | null>;
  updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
}

function fromRow(row: Record<string, unknown>): ShortLinkRecord {
  return {
    id: Number(row.id),
    code: String(row.code),
    targetUrl: String(row.targetUrl),
    ownerTokenHash: String(row.ownerTokenHash),
    clientKey: String(row.clientKey),
    clickCount: Number(row.clickCount ?? 0),
    previewCount: Number(row.previewCount ?? 0),
    createdAt: row.createdAt as Date,
    expiresAt: (row.expiresAt as Date | null) ?? null,
  };
}

/** Prisma's unique-constraint violation (P2002), detected structurally to avoid importing runtime internals. */
function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'P2002';
}

export class PrismaShortLinkRepository implements ShortLinkRepository {
  private readonly links: PrismaShortLinkDelegate;

  constructor(delegate: PrismaShortLinkDelegate) {
    this.links = delegate;
  }

  async create(link: NewShortLink): Promise<ShortLinkRecord> {
    try {
      return fromRow(await this.links.create({ data: { ...link } }));
    } catch (err) {
      if (isUniqueViolation(err)) throw new DuplicateCodeError(link.code);
      throw err;
    }
  }

  async findByCode(code: string): Promise<ShortLinkRecord | null> {
    const row = await this.links.findUnique({ where: { code } });
    return row ? fromRow(row) : null;
  }

  async incrementClicks(code: string): Promise<void> {
    await this.links.updateMany({ where: { code }, data: { clickCount: { increment: 1 } } });
  }

  async incrementPreviews(code: string): Promise<void> {
    await this.links.updateMany({ where: { code }, data: { previewCount: { increment: 1 } } });
  }

  async deleteByCode(code: string): Promise<boolean> {
    const { count } = await this.links.deleteMany({ where: { code } });
    return count > 0;
  }
}

// -------------------------------------------------------------------------------------------------
// In-memory implementation (tests)
// -------------------------------------------------------------------------------------------------

export class InMemoryShortLinkRepository implements ShortLinkRepository {
  readonly rows = new Map<string, ShortLinkRecord>();
  private nextId = 1;
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async create(link: NewShortLink): Promise<ShortLinkRecord> {
    if (this.rows.has(link.code)) throw new DuplicateCodeError(link.code);
    const record: ShortLinkRecord = { ...link, id: this.nextId++, clickCount: 0, previewCount: 0, createdAt: this.now() };
    this.rows.set(link.code, record);
    return { ...record };
  }

  async findByCode(code: string): Promise<ShortLinkRecord | null> {
    const row = this.rows.get(code);
    return row ? { ...row } : null;
  }

  async incrementClicks(code: string): Promise<void> {
    const row = this.rows.get(code);
    if (row) row.clickCount += 1;
  }

  async incrementPreviews(code: string): Promise<void> {
    const row = this.rows.get(code);
    if (row) row.previewCount += 1;
  }

  async deleteByCode(code: string): Promise<boolean> {
    return this.rows.delete(code);
  }
}
