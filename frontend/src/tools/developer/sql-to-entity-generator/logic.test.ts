import { describe, expect, it } from 'vitest';
import { buildRelations, DEFAULT_OPTIONS, generate, SAMPLE_DDL, singularize, TARGETS, toCamelCase, toPascalCase } from './logic';
import { parseDdl } from '@/lib/sql-ddl';

describe('naming helpers', () => {
  it.each([
    ['user_accounts', 'UserAccounts'],
    ['createdAt', 'CreatedAt'],
    ['HTTP_status', 'HttpStatus'],
    ['2fa_codes', '_2faCodes'],
    ['', 'Unnamed'],
  ])('toPascalCase(%s) = %s', (input, expected) => {
    expect(toPascalCase(input)).toBe(expected);
  });

  it('camel-cases', () => {
    expect(toCamelCase('display_name')).toBe('displayName');
    expect(toCamelCase('ID')).toBe('id');
  });

  it.each([
    ['users', 'user'],
    ['categories', 'category'],
    ['addresses', 'address'],
    ['boxes', 'box'],
    ['status', 'status'],
    ['class', 'class'],
    ['metadata', 'metadata'],
  ])('singularize(%s) = %s', (input, expected) => {
    expect(singularize(input)).toBe(expected);
  });
});

describe('generate', () => {
  it('returns empty output for empty input', () => {
    for (const { value } of TARGETS) expect(generate('', value)).toEqual({ code: '', tableCount: 0, errors: [] });
  });

  it('passes parser errors through', () => {
    const result = generate('CREATE TABLE ;', 'typescript');
    expect(result.code).toBe('');
    expect(result.errors).toHaveLength(1);
  });

  it('generates TypeScript interfaces with nullability, enums and column mapping notes', () => {
    const { code, tableCount } = generate(SAMPLE_DDL, 'typescript');
    expect(tableCount).toBe(3);
    expect(code).toContain('export interface User {');
    expect(code).toContain('  displayName: string | null;');
    expect(code).toContain('(column "display_name")');
    expect(code).toContain('  id: string;'); // bigint → string (precision-safe)
    expect(code).toContain('  metadata: unknown | null;');
    expect(code).toContain('export interface PostTag {');
    const enums = generate("CREATE TABLE t (s ENUM('a','b') NOT NULL, tags TEXT[]);", 'typescript').code;
    expect(enums).toContain('s: "a" | "b";');
    expect(enums).toContain('tags: string[] | null;');
  });

  it('respects options (no camelCase, no singularize, Date objects)', () => {
    const { code } = generate(SAMPLE_DDL, 'typescript', { ...DEFAULT_OPTIONS, camelCase: false, singularize: false, datesAsDate: true });
    expect(code).toContain('export interface Users {');
    expect(code).toContain('  display_name: string | null;');
    expect(code).toContain('  created_at: Date;');
  });

  it('generates Zod schemas', () => {
    const { code } = generate(SAMPLE_DDL, 'zod');
    expect(code.startsWith("import { z } from 'zod';")).toBe(true);
    expect(code).toContain('export const userSchema = z.object({');
    expect(code).toContain('  email: z.string().max(255),');
    expect(code).toContain('  isActive: z.boolean(),');
    expect(code).toContain('  createdAt: z.iso.datetime({ offset: true }),');
    expect(code).toContain('export type User = z.infer<typeof userSchema>;');
  });

  it('generates Prisma models with @map, defaults, native types, relations and composite ids', () => {
    const { code } = generate(SAMPLE_DDL, 'prisma');
    expect(code).toContain('model User {');
    expect(code).toContain('  id BigInt @id @default(autoincrement())');
    expect(code).toContain('  email String @unique @db.VarChar(255)');
    expect(code).toContain('  displayName String? @map("display_name") @db.VarChar(100)');
    expect(code).toContain('  isActive Boolean @default(true) @map("is_active")');
    expect(code).toContain('  role String @default("member") @db.VarChar(20)');
    expect(code).toContain('  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz');
    expect(code).toContain('  price Decimal? @db.Decimal(10, 2)');
    expect(code).toContain('  author User @relation(fields: [authorId], references: [id])');
    expect(code).toContain('  posts Post[]');
    expect(code).toContain('  @@id([postId, tag])');
    expect(code).toContain('  @@map("users")');
  });

  it('flags Prisma models without a primary key', () => {
    expect(generate('CREATE TABLE logs (msg text);', 'prisma').code).toContain('No primary key');
  });

  it('generates TypeORM entities with relations', () => {
    const { code } = generate(SAMPLE_DDL, 'typeorm');
    expect(code).toMatch(/^import \{ Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn \} from 'typeorm';/);
    expect(code).toContain('@Entity("users")');
    expect(code).toContain(`@PrimaryGeneratedColumn('increment', { type: "bigint" })`);
    expect(code).toContain('@Column({ type: "varchar", name: "display_name", length: 100, nullable: true })');
    expect(code).toContain('@ManyToOne(() => User, (user) => user.posts)');
    expect(code).toContain('@JoinColumn({ name: "author_id" })');
    expect(code).toContain('@OneToMany(() => Post, (post) => post.author)');
  });

  it('generates JPA entities', () => {
    const { code } = generate(SAMPLE_DDL, 'java');
    expect(code).toContain('import jakarta.persistence.*;');
    expect(code).toContain('import java.math.BigDecimal;');
    expect(code).toContain('import java.time.OffsetDateTime;');
    expect(code).toContain('@Table(name = "users")\npublic class User {');
    expect(code).toContain('@GeneratedValue(strategy = GenerationType.IDENTITY)');
    expect(code).toContain('@Column(name = "email", nullable = false, unique = true, length = 255)');
    expect(code).toContain('@ManyToOne(fetch = FetchType.LAZY)\n    @JoinColumn(name = "author_id")\n    private User author;');
    expect(code).toContain('@OneToMany(mappedBy = "author")');
    expect(code).toContain('public String getEmail() { return email; }');
    expect(code).toContain('// Composite primary key (post_id, tag)');
  });

  it('generates EF Core classes', () => {
    const { code } = generate(SAMPLE_DDL, 'csharp');
    expect(code).toContain('#nullable enable');
    expect(code).toContain('[Table("users")]\npublic class User');
    expect(code).toContain('[Key]\n    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]\n    [Column("id")]\n    public long Id { get; set; }');
    expect(code).toContain('[Required]\n    [MaxLength(255)]\n    public string Email { get; set; } = string.Empty;');
    expect(code).toContain('public string? DisplayName { get; set; }');
    expect(code).toContain('public DateTimeOffset CreatedAt { get; set; }');
    expect(code).toContain('[ForeignKey("AuthorId")]\n    public User? Author { get; set; }');
    expect(code).toContain('public List<Post> Posts { get; set; } = new();');
    expect(code).toContain('[PrimaryKey(nameof(PostId), nameof(Tag))]');
  });

  it('can skip relation fields', () => {
    expect(generate(SAMPLE_DDL, 'prisma', { ...DEFAULT_OPTIONS, relations: false }).code).not.toContain('@relation');
  });
});

describe('buildRelations', () => {
  it('detects one-to-one relations and disambiguates multiple FKs to the same table', () => {
    const { tables } = parseDdl(`
      CREATE TABLE users (id int PRIMARY KEY);
      CREATE TABLE profiles (user_id int PRIMARY KEY REFERENCES users(id));
      CREATE TABLE messages (id int PRIMARY KEY, sender_id int REFERENCES users(id), recipient_id int REFERENCES users(id));`);
    const relations = buildRelations(tables, DEFAULT_OPTIONS);
    const profile = relations.find((r) => r.from.name === 'profiles');
    expect(profile).toMatchObject({ fieldName: 'user', oneToOne: true, backName: 'profile' });
    const messages = relations.filter((r) => r.from.name === 'messages').map((r) => [r.fieldName, r.backName]);
    expect(messages).toEqual([
      ['sender', 'messages'],
      ['recipient', 'messagesByRecipient'],
    ]);
  });
});
