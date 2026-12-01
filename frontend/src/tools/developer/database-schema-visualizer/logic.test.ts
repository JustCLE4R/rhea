import * as dagre from '@dagrejs/dagre';
import { describe, expect, it } from 'vitest';
import { layoutSchema } from './layout';
import { buildSvg, detectFormat, edgePath, escapeXml, nodeSize, parseSchema, SAMPLE_DDL, SAMPLE_PRISMA } from './logic';

describe('parseSchema', () => {
  it('returns an empty model for empty input', () => {
    expect(parseSchema('').model).toEqual({ tables: [], relations: [], enums: [] });
  });

  it('detects the input format', () => {
    expect(detectFormat(SAMPLE_PRISMA)).toBe('prisma');
    expect(detectFormat(SAMPLE_DDL)).toBe('sql');
    expect(detectFormat('random text')).toBe('sql');
  });

  it('builds tables and relations from SQL DDL', () => {
    const { model, format, errors } = parseSchema(SAMPLE_DDL);
    expect(format).toBe('sql');
    expect(errors).toEqual([]);
    expect(model.tables.map((t) => t.name)).toEqual(['users', 'posts', 'post_tags']);
    expect(model.relations).toEqual([
      { id: 'posts:0', from: 'posts', fromColumns: ['author_id'], to: 'users', toColumns: ['id'], kind: 'one-to-many' },
      { id: 'post_tags:0', from: 'post_tags', fromColumns: ['post_id'], to: 'posts', toColumns: ['id'], kind: 'one-to-many' },
    ]);
    const posts = model.tables.find((t) => t.name === 'posts');
    expect(posts?.columns.find((c) => c.name === 'author_id')).toMatchObject({ foreignKey: true, nullable: false });
  });

  it('ignores FKs to tables that are not in the input', () => {
    expect(parseSchema('CREATE TABLE a (b_id int REFERENCES b(id));').model.relations).toEqual([]);
  });

  it('builds tables, relations and enums from a Prisma schema', () => {
    const { model, format, errors } = parseSchema(SAMPLE_PRISMA);
    expect(format).toBe('prisma');
    expect(errors).toEqual([]);
    expect(model.tables.map((t) => t.name)).toEqual(['User', 'Profile', 'Post', 'PostTag']);
    // Relation fields are edges, not columns.
    expect(model.tables.find((t) => t.name === 'User')?.columns.map((c) => c.name)).toEqual(['id', 'email', 'name', 'createdAt']);
    expect(model.tables.find((t) => t.name === 'User')?.columns.find((c) => c.name === 'name')).toMatchObject({ type: 'String?', nullable: true });
    expect(model.relations.map((r) => [r.from, r.fromColumns, r.to, r.kind])).toEqual([
      ['Profile', ['userId'], 'User', 'one-to-one'],
      ['Post', ['authorId'], 'User', 'one-to-many'],
      ['PostTag', ['postId'], 'Post', 'one-to-many'],
    ]);
    expect(model.tables.find((t) => t.name === 'PostTag')?.columns.filter((c) => c.primaryKey).map((c) => c.name)).toEqual(['postId', 'tag']);
    expect(model.enums).toEqual([{ name: 'Status', values: ['DRAFT', 'PUBLISHED'] }]);
  });

  it('reports unreadable Prisma lines', () => {
    const { errors } = parseSchema('model A {\n  id Int @id\n  ???\n}', 'prisma');
    expect(errors[0]).toContain('Could not read');
  });
});

describe('layout + SVG export', () => {
  it('sizes nodes from their content within bounds', () => {
    expect(nodeSize({ name: 't', columns: [] })).toEqual({ width: 160, height: 62 });
    const wide = nodeSize({ name: 't', columns: [{ name: 'x'.repeat(200), type: 'text', primaryKey: false, foreignKey: false, nullable: true, unique: false }] });
    expect(wide.width).toBe(420);
  });

  it('lays out tables without overlap and routes every relation', () => {
    const { model } = parseSchema(SAMPLE_DDL);
    const layout = layoutSchema(dagre, model, 'LR');
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(2);
    expect(layout.edges.every((e) => e.points.length >= 2)).toBe(true);
    for (const a of layout.nodes) {
      for (const b of layout.nodes) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlap).toBe(false);
      }
    }
    expect(layout.width).toBeGreaterThan(0);
  });

  it('exports a standalone, escaped SVG', () => {
    const model = { tables: [{ name: '<script>alert(1)</script>', columns: [{ name: 'a&b', type: 'varchar("x")', primaryKey: true, foreignKey: false, nullable: false, unique: false }] }], relations: [], enums: [] };
    const layout = layoutSchema(dagre, model);
    const svg = buildSvg(model, layout);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('PK a&amp;b');
    expect(svg.trim().endsWith('</svg>')).toBe(true);
  });

  it('escapes XML and builds edge paths', () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;');
    expect(edgePath([{ x: 0, y: 0 }, { x: 10.25, y: 5 }])).toBe('M 0.0 0.0 L 10.3 5.0');
    expect(edgePath([])).toBe('');
  });
});
