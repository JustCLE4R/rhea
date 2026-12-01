import { describe, expect, it } from 'vitest';
import { columnKind, MAX_DDL_LENGTH, parseDdl, SAMPLE_DDL, stripSqlComments } from './sql-ddl';

const table = (sql: string, name: string) => {
  const found = parseDdl(sql).tables.find((t) => t.name === name);
  if (!found) throw new Error(`table ${name} not parsed`);
  return found;
};
const col = (sql: string, tableName: string, column: string) => {
  const found = table(sql, tableName).columns.find((c) => c.name === column);
  if (!found) throw new Error(`column ${column} not parsed`);
  return found;
};

describe('parseDdl', () => {
  it('returns nothing for empty input', () => {
    expect(parseDdl('')).toEqual({ tables: [], errors: [] });
    expect(parseDdl('   \n ')).toEqual({ tables: [], errors: [] });
  });

  it('parses the sample schema: columns, PKs, FKs and composite keys', () => {
    const { tables, errors } = parseDdl(SAMPLE_DDL);
    expect(errors).toEqual([]);
    expect(tables.map((t) => t.name)).toEqual(['users', 'posts', 'post_tags']);
    const users = tables[0];
    expect(users?.primaryKey).toEqual(['id']);
    expect(users?.columns.find((c) => c.name === 'id')).toMatchObject({ baseType: 'bigserial', autoIncrement: true, nullable: false, primaryKey: true });
    expect(users?.columns.find((c) => c.name === 'email')).toMatchObject({ baseType: 'varchar', length: 255, nullable: false, unique: true });
    expect(users?.columns.find((c) => c.name === 'display_name')?.nullable).toBe(true);
    expect(users?.columns.find((c) => c.name === 'role')?.defaultValue).toBe("'member'");
    expect(users?.columns.find((c) => c.name === 'created_at')).toMatchObject({ baseType: 'timestamp with time zone', defaultValue: 'now()' });
    const posts = tables[1];
    expect(posts?.foreignKeys).toEqual([
      expect.objectContaining({ columns: ['author_id'], refTable: 'users', refColumns: ['id'], onDelete: 'CASCADE' }),
    ]);
    expect(posts?.columns.find((c) => c.name === 'price')).toMatchObject({ precision: 10, scale: 2 });
    const tags = tables[2];
    expect(tags?.primaryKey).toEqual(['post_id', 'tag']);
    expect(tags?.foreignKeys[0]).toMatchObject({ name: 'fk_post', columns: ['post_id'], refTable: 'posts', refColumns: ['id'] });
  });

  it('handles MySQL quoting, AUTO_INCREMENT, UNSIGNED, ENUM, charset, comments and table options', () => {
    const sql = `
      CREATE TABLE IF NOT EXISTS \`shop\`.\`orders\` (
        \`id\` int(10) unsigned NOT NULL AUTO_INCREMENT COMMENT 'Order id',
        \`status\` enum('new','paid','it''s shipped') NOT NULL DEFAULT 'new',
        \`note\` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
        \`active\` tinyint(1) NOT NULL DEFAULT '1',
        \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_status\` (\`status\`),
        UNIQUE KEY \`uq_note\` (\`note\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='All orders';`;
    const orders = table(sql, 'orders');
    expect(orders.schema).toBe('shop');
    expect(orders.comment).toBe('All orders');
    expect(orders.columns.find((c) => c.name === 'id')).toMatchObject({ unsigned: true, autoIncrement: true, primaryKey: true, comment: 'Order id', length: 10 });
    expect(orders.columns.find((c) => c.name === 'status')?.enumValues).toEqual(['new', 'paid', "it's shipped"]);
    expect(orders.columns.find((c) => c.name === 'note')).toMatchObject({ baseType: 'varchar', length: 64, unique: true, defaultValue: 'NULL' });
    expect(columnKind(col(sql, 'orders', 'active'))).toBe('boolean');
    expect(col(sql, 'orders', 'updated_at').defaultValue).toBe('CURRENT_TIMESTAMP');
  });

  it('handles PostgreSQL identity, arrays, casts, quoted identifiers and schemas', () => {
    const sql = `CREATE TABLE "public"."Event Log" (
      "id" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tags text[] NOT NULL DEFAULT '{}'::text[],
      payload jsonb,
      code character varying(12),
      amount numeric(12,4) CHECK (amount >= 0)
    );`;
    const t = table(sql, 'Event Log');
    expect(t.schema).toBe('public');
    expect(t.columns.find((c) => c.name === 'id')).toMatchObject({ autoIncrement: true, primaryKey: true });
    expect(t.columns.find((c) => c.name === 'tags')).toMatchObject({ isArray: true, baseType: 'text', nullable: false });
    expect(t.columns.find((c) => c.name === 'code')).toMatchObject({ baseType: 'character varying', length: 12 });
    expect(t.columns.find((c) => c.name === 'amount')).toMatchObject({ precision: 12, scale: 4 });
  });

  it('handles SQLite AUTOINCREMENT and SQL Server brackets/IDENTITY', () => {
    expect(col('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);', 't', 'id')).toMatchObject({ autoIncrement: true, primaryKey: true });
    const mssql = 'CREATE TABLE [dbo].[Customers] ([Id] INT IDENTITY(1,1) NOT NULL, [Name] NVARCHAR(50) NULL, CONSTRAINT [PK_Customers] PRIMARY KEY CLUSTERED ([Id] ASC));';
    const customers = table(mssql, 'Customers');
    expect(customers.schema).toBe('dbo');
    expect(customers.primaryKey).toEqual(['Id']);
    expect(customers.columns.find((c) => c.name === 'Id')).toMatchObject({ autoIncrement: true, primaryKey: true });
  });

  it('applies ALTER TABLE ADD CONSTRAINT foreign/primary keys from dumps', () => {
    const sql = `
      CREATE TABLE a (id int NOT NULL);
      CREATE TABLE b (id int, a_id int);
      ALTER TABLE ONLY a ADD CONSTRAINT a_pkey PRIMARY KEY (id);
      ALTER TABLE b ADD CONSTRAINT b_a_fk FOREIGN KEY (a_id) REFERENCES a(id) ON UPDATE SET NULL;
      CREATE INDEX idx ON b (a_id);`;
    const { tables } = parseDdl(sql);
    expect(tables.find((t) => t.name === 'a')?.primaryKey).toEqual(['id']);
    expect(tables.find((t) => t.name === 'b')?.foreignKeys[0]).toMatchObject({ name: 'b_a_fk', refTable: 'a', onUpdate: 'SET NULL' });
  });

  it('ignores comments and non-table statements, and survives semicolons in strings', () => {
    const sql = `-- leading comment; with semicolon
      /* block; comment */
      INSERT INTO x VALUES ('a;b');
      CREATE TABLE notes (body text DEFAULT 'semi;colon' -- trailing
      );
      CREATE VIEW v AS SELECT 1;`;
    const { tables, errors } = parseDdl(sql);
    expect(errors).toEqual([]);
    expect(tables).toHaveLength(1);
    expect(tables[0]?.columns[0]?.defaultValue).toBe("'semi;colon'");
  });

  it('reports malformed statements with line numbers instead of throwing', () => {
    const { tables, errors } = parseDdl('\n\nCREATE TABLE ;\nCREATE TABLE ok (id int);');
    expect(tables.map((t) => t.name)).toEqual(['ok']);
    expect(errors[0]).toMatchObject({ line: 3 });
  });

  it('warns on duplicate tables (last wins)', () => {
    const { tables, errors } = parseDdl('CREATE TABLE t (a int); CREATE TABLE t (b int);');
    expect(tables[0]?.columns.map((c) => c.name)).toEqual(['b']);
    expect(errors[0]?.message).toContain('more than once');
  });

  it('survives unbalanced parentheses and garbage', () => {
    expect(() => parseDdl('CREATE TABLE broken (id int, name varchar(10')).not.toThrow();
    expect(() => parseDdl(')))((( CREATE TABLE')).not.toThrow();
    expect(parseDdl('x'.repeat(MAX_DDL_LENGTH + 1)).errors[0]?.message).toContain('larger than');
  });
});

describe('columnKind', () => {
  it.each([
    ['varchar', 'string'],
    ['text', 'text'],
    ['int', 'int'],
    ['bigint', 'bigint'],
    ['decimal', 'decimal'],
    ['double precision', 'float'],
    ['boolean', 'boolean'],
    ['timestamp with time zone', 'datetime'],
    ['date', 'date'],
    ['jsonb', 'json'],
    ['bytea', 'binary'],
    ['uuid', 'uuid'],
    ['geometry', 'unknown'],
  ] as const)('%s → %s', (baseType, kind) => {
    expect(columnKind({ baseType, length: null, enumValues: null, precision: null })).toBe(kind);
  });
});

describe('stripSqlComments', () => {
  it('keeps strings and quoted identifiers intact', () => {
    expect(stripSqlComments("SELECT '--not' -- yes\n, \"a#b\" # mysql\n/*x\ny*/1")).toBe("SELECT '--not' \n, \"a#b\" \n   \n   1");
  });
});
