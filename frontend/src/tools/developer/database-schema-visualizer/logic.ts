import { parseDdl } from '@/lib/sql-ddl';

/** Pure schema model, parsers (SQL DDL via @/lib/sql-ddl, Prisma schema) and SVG export. */

export interface SchemaColumn {
  name: string;
  type: string;
  primaryKey: boolean;
  foreignKey: boolean;
  nullable: boolean;
  unique: boolean;
}

export interface SchemaTable {
  name: string;
  columns: SchemaColumn[];
}

export interface SchemaRelation {
  id: string;
  from: string;
  fromColumns: string[];
  to: string;
  toColumns: string[];
  /** Cardinality on the referenced side: one (1:1) or many (1:n). */
  kind: 'one-to-one' | 'one-to-many';
}

export interface SchemaModel {
  tables: SchemaTable[];
  relations: SchemaRelation[];
  enums: { name: string; values: string[] }[];
}

export type SchemaFormat = 'sql' | 'prisma';

export interface ParseSchemaResult {
  model: SchemaModel;
  format: SchemaFormat;
  errors: string[];
}

const EMPTY: SchemaModel = { tables: [], relations: [], enums: [] };

export function detectFormat(text: string): SchemaFormat {
  if (/^\s*(model|enum|datasource|generator)\s+\w+\s*\{/m.test(text) && !/create\s+table/i.test(text)) return 'prisma';
  return 'sql';
}

export function parseSqlSchema(sql: string): { model: SchemaModel; errors: string[] } {
  const parsed = parseDdl(sql);
  const tableNames = new Set(parsed.tables.map((t) => t.name.toLowerCase()));
  const relations: SchemaRelation[] = [];
  const tables: SchemaTable[] = parsed.tables.map((table) => {
    const fkColumns = new Set(table.foreignKeys.flatMap((fk) => fk.columns));
    for (const [index, fk] of table.foreignKeys.entries()) {
      if (!tableNames.has(fk.refTable.toLowerCase())) continue;
      const target = parsed.tables.find((t) => t.name.toLowerCase() === fk.refTable.toLowerCase());
      const oneToOne =
        fk.columns.length === 1 &&
        (table.columns.some((c) => c.name === fk.columns[0] && c.unique) || (table.primaryKey.length === 1 && table.primaryKey[0] === fk.columns[0]));
      relations.push({
        id: `${table.name}:${index}`,
        from: table.name,
        fromColumns: fk.columns,
        to: target?.name ?? fk.refTable,
        toColumns: fk.refColumns.length > 0 ? fk.refColumns : (target?.primaryKey ?? []),
        kind: oneToOne ? 'one-to-one' : 'one-to-many',
      });
    }
    return {
      name: table.name,
      columns: table.columns.map((c) => ({
        name: c.name,
        type: c.rawType,
        primaryKey: c.primaryKey,
        foreignKey: fkColumns.has(c.name),
        nullable: c.nullable,
        unique: c.unique,
      })),
    };
  });
  return { model: { tables, relations, enums: [] }, errors: parsed.errors.map((e) => `Line ${e.line}: ${e.message}`) };
}

/** First `[a, b]` list in a line, e.g. `@@id([postId, tag])`. */
function firstList(line: string): string[] {
  const match = /\[([^\]]*)\]/.exec(line);
  return match?.[1] ? match[1].split(',').map((s) => s.trim().split('(')[0]?.trim() ?? '').filter(Boolean) : [];
}

function listArg(attrs: string, key: string): string[] {
  const match = new RegExp(`${key}\\s*:\\s*\\[([^\\]]*)\\]`).exec(attrs);
  return match?.[1] ? match[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
}

/** Parses Prisma `model` / `enum` blocks (comments stripped). Relation fields become edges, not columns. */
export function parsePrismaSchema(text: string): { model: SchemaModel; errors: string[] } {
  const errors: string[] = [];
  const source = text.replace(/\/\/[^\n]*/g, '');
  const blocks = [...source.matchAll(/\b(model|enum|view|type)\s+(\w+)\s*\{([^}]*)\}/g)];
  const modelNames = new Set(blocks.filter((b) => b[1] === 'model' || b[1] === 'view').map((b) => b[2] ?? ''));
  const tables: SchemaTable[] = [];
  const enums: SchemaModel['enums'] = [];
  const pending: { from: string; fields: string[]; to: string; references: string[]; field: string; unique: boolean }[] = [];

  for (const block of blocks) {
    const [, kind = '', name = '', body = ''] = block;
    if (kind === 'enum') {
      enums.push({ name, values: body.split(/\s+/).map((v) => v.trim()).filter((v) => v !== '' && !v.startsWith('@')) });
      continue;
    }
    if (kind === 'type') continue;
    const columns: SchemaColumn[] = [];
    let compositeId: string[] = [];
    const compositeUniques: string[][] = [];
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (line === '') continue;
      if (line.startsWith('@@')) {
        if (line.startsWith('@@id')) compositeId = firstList(line);
        if (line.startsWith('@@unique')) compositeUniques.push(firstList(line));
        continue;
      }
      const match = /^(\w+)\s+([\w.]+(?:\([^)]*\))?)(\[\])?(\?)?\s*(.*)$/.exec(line);
      if (!match) {
        errors.push(`Could not read the line "${line.slice(0, 60)}" in ${kind} ${name}.`);
        continue;
      }
      const [, field = '', type = '', list, optional, attrs = ''] = match;
      if (modelNames.has(type)) {
        // Relation field: the side with `fields:` owns the foreign key.
        const fields = listArg(attrs, 'fields');
        if (fields.length > 0) pending.push({ from: name, fields, to: type, references: listArg(attrs, 'references'), field, unique: false });
        continue;
      }
      columns.push({
        name: field,
        type: `${type}${list ? '[]' : ''}${optional ? '?' : ''}`,
        primaryKey: /@id\b/.test(attrs),
        foreignKey: false,
        nullable: Boolean(optional),
        unique: /@unique\b/.test(attrs),
      });
    }
    for (const column of columns) if (compositeId.includes(column.name)) column.primaryKey = true;
    for (const unique of compositeUniques) if (unique.length === 1) for (const column of columns) if (column.name === unique[0]) column.unique = true;
    tables.push({ name, columns });
  }

  const relations: SchemaRelation[] = pending.map((rel, index) => {
    const table = tables.find((t) => t.name === rel.from);
    for (const column of table?.columns ?? []) if (rel.fields.includes(column.name)) column.foreignKey = true;
    // 1:1 only when the FK column is unique or is the table's *entire* primary key.
    const pkCount = table?.columns.filter((c) => c.primaryKey).length ?? 0;
    const oneToOne = rel.fields.length === 1 && Boolean(table?.columns.find((c) => c.name === rel.fields[0] && (c.unique || (c.primaryKey && pkCount === 1))));
    return { id: `${rel.from}:${index}`, from: rel.from, fromColumns: rel.fields, to: rel.to, toColumns: rel.references, kind: oneToOne ? 'one-to-one' : 'one-to-many' };
  });
  return { model: { tables, relations, enums }, errors };
}

export function parseSchema(text: string, format: SchemaFormat | 'auto' = 'auto'): ParseSchemaResult {
  if (text.trim() === '') return { model: EMPTY, format: format === 'auto' ? 'sql' : format, errors: [] };
  const resolved = format === 'auto' ? detectFormat(text) : format;
  const { model, errors } = resolved === 'prisma' ? parsePrismaSchema(text) : parseSqlSchema(text);
  return { model, format: resolved, errors };
}

// -------------------------------------------------------------------------------------------------
// Geometry & SVG export
// -------------------------------------------------------------------------------------------------

export const NODE = { headerHeight: 32, rowHeight: 22, paddingX: 12, charWidth: 7.2, minWidth: 160, maxWidth: 420 } as const;

export function nodeSize(table: SchemaTable): { width: number; height: number } {
  const longestRow = table.columns.reduce((max, c) => Math.max(max, c.name.length + c.type.length + 6), 0);
  const textWidth = Math.max(table.name.length + 2, longestRow) * NODE.charWidth + NODE.paddingX * 2;
  return {
    width: Math.round(Math.min(NODE.maxWidth, Math.max(NODE.minWidth, textWidth))),
    height: NODE.headerHeight + Math.max(1, table.columns.length) * NODE.rowHeight + 8,
  };
}

export interface LaidOutNode {
  name: string;
  x: number; // top-left
  y: number;
  width: number;
  height: number;
}

export interface LaidOutEdge {
  id: string;
  points: { x: number; y: number }[];
}

export interface SchemaLayout {
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
  width: number;
  height: number;
}

export function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, Math.max(1, maxChars - 1))}…` : text;
}

export function edgePath(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  return `M ${first?.x.toFixed(1)} ${first?.y.toFixed(1)} ${rest.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')}`.trim();
}

/** Standalone SVG (light theme, system fonts) of the laid-out schema. All text is XML-escaped. */
export function buildSvg(model: SchemaModel, layout: SchemaLayout): string {
  const margin = 24;
  const width = Math.ceil(layout.width + margin * 2);
  const height = Math.ceil(layout.height + margin * 2);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${-margin} ${-margin} ${width} ${height}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="12">`,
    '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b"/></marker></defs>',
    `<rect x="${-margin}" y="${-margin}" width="${width}" height="${height}" fill="#ffffff"/>`,
  ];
  for (const edge of layout.edges) {
    parts.push(`<path d="${edgePath(edge.points)}" fill="none" stroke="#64748b" stroke-width="1.5" marker-end="url(#arrow)"/>`);
  }
  for (const node of layout.nodes) {
    const table = model.tables.find((t) => t.name === node.name);
    if (!table) continue;
    const maxChars = Math.floor((node.width - NODE.paddingX * 2) / NODE.charWidth);
    parts.push(`<g transform="translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})">`);
    parts.push(`<rect width="${node.width}" height="${node.height}" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`);
    parts.push(`<path d="M 0 8 Q 0 0 8 0 L ${node.width - 8} 0 Q ${node.width} 0 ${node.width} 8 L ${node.width} ${NODE.headerHeight} L 0 ${NODE.headerHeight} Z" fill="#0f172a"/>`);
    parts.push(`<text x="${NODE.paddingX}" y="21" fill="#ffffff" font-weight="600">${escapeXml(truncate(table.name, maxChars))}</text>`);
    table.columns.forEach((column, i) => {
      const y = NODE.headerHeight + 16 + i * NODE.rowHeight;
      const marker = column.primaryKey ? 'PK ' : column.foreignKey ? 'FK ' : '';
      parts.push(`<text x="${NODE.paddingX}" y="${y}" fill="${column.primaryKey ? '#b45309' : column.foreignKey ? '#2563eb' : '#0f172a'}">${escapeXml(truncate(`${marker}${column.name}`, Math.floor(maxChars * 0.6)))}</text>`);
      parts.push(`<text x="${node.width - NODE.paddingX}" y="${y}" fill="#64748b" text-anchor="end">${escapeXml(truncate(column.type + (column.nullable ? '' : ' !'), Math.floor(maxChars * 0.45)))}</text>`);
    });
    parts.push('</g>');
  }
  parts.push('</svg>');
  return parts.join('\n');
}

export const SAMPLE_PRISMA = `// Sample Prisma schema
model User {
  id        Int       @id @default(autoincrement())
  email     String    @unique
  name      String?
  profile   Profile?
  posts     Post[]
  createdAt DateTime  @default(now())
}

model Profile {
  userId Int    @id
  bio    String?
  user   User   @relation(fields: [userId], references: [id])
}

model Post {
  id       Int      @id @default(autoincrement())
  title    String
  authorId Int
  author   User     @relation(fields: [authorId], references: [id])
  tags     PostTag[]
  status   Status   @default(DRAFT)
}

model PostTag {
  postId Int
  tag    String
  post   Post   @relation(fields: [postId], references: [id])

  @@id([postId, tag])
}

enum Status {
  DRAFT
  PUBLISHED
}
`;

export { SAMPLE_DDL } from '@/lib/sql-ddl';
