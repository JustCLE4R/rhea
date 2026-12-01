import { columnKind, type ColumnKind, type DdlColumn, type DdlTable, parseDdl } from '@/lib/sql-ddl';

/** Pure code generators: parsed SQL DDL → TypeScript, Zod, Prisma, TypeORM, JPA (Java), EF Core (C#). */

export type Target = 'typescript' | 'zod' | 'prisma' | 'typeorm' | 'java' | 'csharp';

export const TARGETS: readonly { value: Target; label: string; language: 'typescript' | 'prisma' | 'java' | 'csharp'; extension: string }[] = [
  { value: 'typescript', label: 'TypeScript interfaces', language: 'typescript', extension: 'ts' },
  { value: 'zod', label: 'Zod schemas', language: 'typescript', extension: 'ts' },
  { value: 'prisma', label: 'Prisma models', language: 'prisma', extension: 'prisma' },
  { value: 'typeorm', label: 'TypeORM entities', language: 'typescript', extension: 'ts' },
  { value: 'java', label: 'Java (JPA)', language: 'java', extension: 'java' },
  { value: 'csharp', label: 'C# (EF Core)', language: 'csharp', extension: 'cs' },
];

export interface GeneratorOptions {
  /** Convert snake_case columns to camelCase/PascalCase properties (mapped back to the column). */
  camelCase: boolean;
  /** Singularize table names for class/model names (`users` → `User`). */
  singularize: boolean;
  /** TypeScript/Zod: represent dates as `Date` (true) or ISO `string` (false). */
  datesAsDate: boolean;
  /** Prisma/TypeORM/JPA/EF: emit relation fields from foreign keys. */
  relations: boolean;
}

export const DEFAULT_OPTIONS: GeneratorOptions = { camelCase: true, singularize: true, datesAsDate: false, relations: true };

export interface GenerateResult {
  code: string;
  tableCount: number;
  errors: { message: string; line: number }[];
}

// -------------------------------------------------------------------------------------------------
// Naming
// -------------------------------------------------------------------------------------------------

function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

export function toPascalCase(name: string): string {
  const result = words(name)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('');
  if (result === '') return 'Unnamed';
  return /^\d/.test(result) ? `_${result}` : result;
}

export function toCamelCase(name: string): string {
  const pascal = toPascalCase(name);
  return pascal.startsWith('_') ? pascal : pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export function singularize(word: string): string {
  const lower = word.toLowerCase();
  if (/(status|news|series|species|data|info|metadata)$/.test(lower)) return word;
  if (/ies$/i.test(word) && word.length > 3) return word.slice(0, -3) + (word.slice(-3) === 'IES' ? 'Y' : 'y');
  if (/(sses|shes|ches|xes|zzes)$/i.test(word)) return word.slice(0, -2);
  if (/ss$/i.test(word)) return word;
  if (/s$/i.test(word) && word.length > 1) return word.slice(0, -1);
  return word;
}

function className(table: DdlTable, options: GeneratorOptions): string {
  const parts = words(table.name);
  if (options.singularize && parts.length > 0) parts[parts.length - 1] = singularize(parts[parts.length - 1] ?? '');
  return toPascalCase(parts.join('_'));
}

function propertyName(column: DdlColumn, options: GeneratorOptions): string {
  const safe = column.name.replace(/[^A-Za-z0-9_$]/g, '_');
  if (options.camelCase) return toCamelCase(column.name);
  return /^[A-Za-z_$][\w$]*$/.test(safe) && !/^\d/.test(safe) ? safe : `_${safe}`;
}

const tsKey = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));
const quoteJava = (value: string) => JSON.stringify(value);

// -------------------------------------------------------------------------------------------------
// Relations (from foreign keys)
// -------------------------------------------------------------------------------------------------

interface Relation {
  /** Table that owns the FK. */
  from: DdlTable;
  to: DdlTable;
  columns: string[];
  refColumns: string[];
  /** Name of the relation property on the owning side (e.g. `author` for `author_id`). */
  fieldName: string;
  /** Name of the back-reference list on the referenced side (e.g. `posts`). */
  backName: string;
  oneToOne: boolean;
}

function relationName(columns: string[], target: DdlTable, options: GeneratorOptions): string {
  if (columns.length === 1) {
    const column = columns[0] ?? '';
    const stripped = column.replace(/(_id|Id|_ID|_fk)$/, '');
    if (stripped !== column && stripped !== '') return toCamelCase(stripped);
  }
  return toCamelCase(className(target, options));
}

export function buildRelations(tables: readonly DdlTable[], options: GeneratorOptions): Relation[] {
  const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const relations: Relation[] = [];
  for (const table of tables) {
    for (const fk of table.foreignKeys) {
      const target = byName.get(fk.refTable.toLowerCase());
      if (!target) continue;
      const refColumns = fk.refColumns.length > 0 ? fk.refColumns : target.primaryKey;
      const oneToOne =
        fk.columns.length === 1 &&
        (table.columns.some((c) => c.name === fk.columns[0] && c.unique) ||
          (table.primaryKey.length === 1 && table.primaryKey[0] === fk.columns[0]));
      const fieldName = relationName(fk.columns, target, options);
      const backBase = toCamelCase(className(table, options));
      relations.push({
        from: table,
        to: target,
        columns: fk.columns,
        refColumns,
        fieldName,
        backName: oneToOne ? backBase : `${backBase}s`.replace(/ys$/, 'ies').replace(/ss$/, 'sses'),
        oneToOne,
      });
    }
  }
  // Disambiguate multiple relations between the same two tables / clashes with column properties.
  const seen = new Map<string, number>();
  for (const relation of relations) {
    const key = `${relation.to.name}:${relation.backName}`;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > 1) relation.backName = `${relation.backName}By${toPascalCase(relation.fieldName)}`;
    const clash = relation.from.columns.some((c) => propertyName(c, options) === relation.fieldName);
    if (clash) relation.fieldName = `${relation.fieldName}Rel`;
  }
  return relations;
}

// -------------------------------------------------------------------------------------------------
// TypeScript & Zod
// -------------------------------------------------------------------------------------------------

function tsType(kind: ColumnKind, column: DdlColumn, options: GeneratorOptions): string {
  let type: string;
  switch (kind) {
    case 'string':
    case 'text':
    case 'uuid':
      type = 'string';
      break;
    case 'int':
    case 'float':
      type = 'number';
      break;
    case 'bigint':
    case 'decimal':
      type = 'string'; // precision-safe: drivers usually return these as strings
      break;
    case 'boolean':
      type = 'boolean';
      break;
    case 'date':
    case 'datetime':
    case 'time':
      type = kind !== 'time' && options.datesAsDate ? 'Date' : 'string';
      break;
    case 'json':
      type = 'unknown';
      break;
    case 'binary':
      type = 'Uint8Array';
      break;
    case 'enum':
      type = (column.enumValues ?? []).map((v) => JSON.stringify(v)).join(' | ') || 'string';
      break;
    default:
      type = 'unknown';
  }
  if (column.isArray) type = type.includes('|') ? `(${type})[]` : `${type}[]`;
  return type;
}

function commentFor(column: DdlColumn): string {
  const bits = [column.rawType];
  if (column.primaryKey) bits.push('PK');
  if (column.autoIncrement) bits.push('auto-increment');
  if (column.unique && !column.primaryKey) bits.push('unique');
  if (column.defaultValue) bits.push(`default ${column.defaultValue}`);
  if (column.references) bits.push(`→ ${column.references.table}`);
  return bits.join(', ');
}

function generateTypeScript(tables: readonly DdlTable[], options: GeneratorOptions): string {
  return tables
    .map((table) => {
      const lines = table.columns.map((column) => {
        const type = tsType(columnKind(column), column, options);
        const prop = tsKey(propertyName(column, options));
        const mapped = options.camelCase && prop !== column.name ? ` (column "${column.name}")` : '';
        return `  /** ${commentFor(column)}${mapped} */\n  ${prop}: ${type}${column.nullable ? ' | null' : ''};`;
      });
      const doc = table.comment ? `/** ${table.comment} */\n` : `/** Table "${table.name}" */\n`;
      return `${doc}export interface ${className(table, options)} {\n${lines.join('\n')}\n}`;
    })
    .join('\n\n');
}

function zodType(kind: ColumnKind, column: DdlColumn, options: GeneratorOptions): string {
  let expr: string;
  switch (kind) {
    case 'string':
      expr = column.length ? `z.string().max(${column.length})` : 'z.string()';
      break;
    case 'text':
      expr = 'z.string()';
      break;
    case 'uuid':
      expr = 'z.uuid()';
      break;
    case 'int':
      expr = column.unsigned ? 'z.number().int().nonnegative()' : 'z.number().int()';
      break;
    case 'float':
      expr = 'z.number()';
      break;
    case 'bigint':
      expr = 'z.string().regex(/^-?\\d+$/)';
      break;
    case 'decimal':
      expr = 'z.string().regex(/^-?\\d+(\\.\\d+)?$/)';
      break;
    case 'boolean':
      expr = 'z.boolean()';
      break;
    case 'date':
      expr = options.datesAsDate ? 'z.coerce.date()' : 'z.iso.date()';
      break;
    case 'datetime':
      expr = options.datesAsDate ? 'z.coerce.date()' : 'z.iso.datetime({ offset: true })';
      break;
    case 'time':
      expr = 'z.iso.time()';
      break;
    case 'json':
      expr = 'z.unknown()';
      break;
    case 'binary':
      expr = 'z.instanceof(Uint8Array)';
      break;
    case 'enum':
      expr = `z.enum([${(column.enumValues ?? []).map((v) => JSON.stringify(v)).join(', ')}])`;
      break;
    default:
      expr = 'z.unknown()';
  }
  if (column.isArray) expr = `z.array(${expr})`;
  if (column.nullable) expr += '.nullable()';
  return expr;
}

function generateZod(tables: readonly DdlTable[], options: GeneratorOptions): string {
  const blocks = tables.map((table) => {
    const name = className(table, options);
    const schemaName = `${name.charAt(0).toLowerCase()}${name.slice(1)}Schema`;
    const lines = table.columns.map((column) => `  ${tsKey(propertyName(column, options))}: ${zodType(columnKind(column), column, options)},`);
    return `export const ${schemaName} = z.object({\n${lines.join('\n')}\n});\nexport type ${name} = z.infer<typeof ${schemaName}>;`;
  });
  return `import { z } from 'zod';\n\n${blocks.join('\n\n')}`;
}

// -------------------------------------------------------------------------------------------------
// Prisma
// -------------------------------------------------------------------------------------------------

function prismaScalar(kind: ColumnKind): string {
  switch (kind) {
    case 'string':
    case 'text':
    case 'uuid':
    case 'enum':
      return 'String';
    case 'int':
      return 'Int';
    case 'bigint':
      return 'BigInt';
    case 'float':
      return 'Float';
    case 'decimal':
      return 'Decimal';
    case 'boolean':
      return 'Boolean';
    case 'date':
    case 'datetime':
    case 'time':
      return 'DateTime';
    case 'json':
      return 'Json';
    case 'binary':
      return 'Bytes';
    default:
      return 'Unsupported';
  }
}

function prismaNative(column: DdlColumn, kind: ColumnKind): string | null {
  if (kind === 'string' && column.length) return /char$/.test(column.baseType) && !/var/.test(column.baseType) ? `@db.Char(${column.length})` : `@db.VarChar(${column.length})`;
  if (kind === 'decimal' && column.precision !== null) return `@db.Decimal(${column.precision}, ${column.scale ?? 0})`;
  if (kind === 'text' && column.baseType !== 'text') return null;
  if (kind === 'uuid') return '@db.Uuid';
  if (kind === 'date') return '@db.Date';
  if (kind === 'time') return '@db.Time';
  if (kind === 'datetime' && /with time zone|timestamptz/.test(column.baseType)) return '@db.Timestamptz';
  return null;
}

function prismaDefault(column: DdlColumn, kind: ColumnKind): string | null {
  if (column.autoIncrement) return kind === 'uuid' ? '@default(uuid())' : '@default(autoincrement())';
  const value = column.defaultValue;
  if (!value || value.toUpperCase() === 'NULL') return null;
  if (/^(now\(\)|current_timestamp(\(\d*\))?|getdate\(\)|sysdatetime\(\))$/i.test(value)) return '@default(now())';
  if (/^(gen_random_uuid|uuid_generate_v4|newid|uuid)\(\)$/i.test(value)) return '@default(uuid())';
  if (kind === 'boolean') {
    if (/^(true|'?1'?|b'1')$/i.test(value)) return '@default(true)';
    if (/^(false|'?0'?|b'0')$/i.test(value)) return '@default(false)';
  }
  const str = /^'(.*)'(::[\w ]+)?$/s.exec(value);
  if (str) return `@default(${JSON.stringify(str[1] ?? '')})`;
  if (/^-?\d+(\.\d+)?$/.test(value)) return `@default(${value})`;
  return `@default(dbgenerated(${JSON.stringify(value)}))`;
}

function generatePrisma(tables: readonly DdlTable[], options: GeneratorOptions): string {
  const relations = options.relations ? buildRelations(tables, options) : [];
  return tables
    .map((table) => {
      const model = className(table, options);
      const lines: string[] = [];
      for (const column of table.columns) {
        const kind = columnKind(column);
        const field = propertyName(column, options);
        let type = prismaScalar(kind);
        if (type === 'Unsupported') type = `Unsupported(${JSON.stringify(column.rawType)})`;
        if (column.isArray) type += '[]';
        else if (column.nullable) type += '?';
        const attrs: string[] = [];
        if (column.primaryKey && table.primaryKey.length === 1) attrs.push('@id');
        const def = prismaDefault(column, kind);
        if (def) attrs.push(def);
        if (column.unique && !column.primaryKey) attrs.push('@unique');
        if (field !== column.name) attrs.push(`@map(${JSON.stringify(column.name)})`);
        const native = prismaNative(column, kind);
        if (native) attrs.push(native);
        lines.push(`  ${field} ${type}${attrs.length ? ` ${attrs.join(' ')}` : ''}`);
      }
      for (const relation of relations.filter((r) => r.from === table)) {
        const nullable = relation.columns.some((c) => table.columns.find((col) => col.name === c)?.nullable);
        const fields = relation.columns.map((c) => {
          const col = table.columns.find((x) => x.name === c);
          return col ? propertyName(col, options) : toCamelCase(c);
        });
        const references = relation.refColumns.map((c) => {
          const col = relation.to.columns.find((x) => x.name === c);
          return col ? propertyName(col, options) : toCamelCase(c);
        });
        lines.push(`  ${relation.fieldName} ${className(relation.to, options)}${nullable ? '?' : ''} @relation(fields: [${fields.join(', ')}], references: [${references.join(', ')}])`);
      }
      for (const relation of relations.filter((r) => r.to === table)) {
        lines.push(`  ${relation.backName} ${className(relation.from, options)}${relation.oneToOne ? '?' : '[]'}`);
      }
      const blockAttrs: string[] = [];
      if (table.primaryKey.length > 1) {
        const ids = table.primaryKey.map((c) => {
          const col = table.columns.find((x) => x.name === c);
          return col ? propertyName(col, options) : toCamelCase(c);
        });
        blockAttrs.push(`@@id([${ids.join(', ')}])`);
      }
      for (const unique of table.uniques.filter((u) => u.length > 1)) {
        blockAttrs.push(`@@unique([${unique.map((c) => toCamelCase(c)).join(', ')}])`);
      }
      if (model !== table.name) blockAttrs.push(`@@map(${JSON.stringify(table.name)})`);
      if (table.primaryKey.length === 0) lines.unshift('  // No primary key in the DDL: Prisma requires @id, @@id or @unique on a model.');
      const body = [...lines, ...(blockAttrs.length ? ['', ...blockAttrs.map((a) => `  ${a}`)] : [])];
      return `model ${model} {\n${body.join('\n')}\n}`;
    })
    .join('\n\n');
}

// -------------------------------------------------------------------------------------------------
// TypeORM
// -------------------------------------------------------------------------------------------------

const SERIAL_TYPES: Readonly<Record<string, string>> = { serial: 'int', serial4: 'int', smallserial: 'smallint', bigserial: 'bigint', serial8: 'bigint' };

function typeormColumnType(column: DdlColumn): string {
  if (column.baseType === 'unknown') return 'varchar';
  return SERIAL_TYPES[column.baseType] ?? column.baseType;
}

function generateTypeOrm(tables: readonly DdlTable[], options: GeneratorOptions): string {
  const relations = options.relations ? buildRelations(tables, options) : [];
  const imports = new Set(['Entity', 'Column']);
  const blocks = tables.map((table) => {
    const name = className(table, options);
    const lines: string[] = [];
    for (const column of table.columns) {
      const kind = columnKind(column);
      const prop = propertyName(column, options);
      const opts: string[] = [];
      if (prop !== column.name) opts.push(`name: ${JSON.stringify(column.name)}`);
      let decorator: string;
      if (column.primaryKey && column.autoIncrement) {
        imports.add('PrimaryGeneratedColumn');
        decorator = kind === 'uuid' ? "@PrimaryGeneratedColumn('uuid'" : `@PrimaryGeneratedColumn('increment'`;
        if (kind !== 'uuid') opts.unshift(`type: ${JSON.stringify(typeormColumnType(column))}`);
        decorator += opts.length ? `, { ${opts.join(', ')} })` : ')';
      } else {
        const base = column.primaryKey ? 'PrimaryColumn' : 'Column';
        imports.add(base);
        opts.unshift(`type: ${JSON.stringify(column.isArray ? typeormColumnType(column) : typeormColumnType(column))}`);
        if (column.isArray) opts.push('array: true');
        if (column.length && (kind === 'string' || kind === 'binary')) opts.push(`length: ${column.length}`);
        if (column.precision !== null) opts.push(`precision: ${column.precision}`);
        if (column.scale !== null) opts.push(`scale: ${column.scale}`);
        if (column.enumValues) opts.push(`enum: [${column.enumValues.map((v) => JSON.stringify(v)).join(', ')}]`);
        if (column.unsigned) opts.push('unsigned: true');
        if (column.nullable && !column.primaryKey) opts.push('nullable: true');
        if (column.unique && !column.primaryKey) opts.push('unique: true');
        if (column.defaultValue && column.defaultValue.toUpperCase() !== 'NULL') opts.push(`default: () => ${JSON.stringify(column.defaultValue)}`);
        decorator = `@${base}({ ${opts.join(', ')} })`;
      }
      const type = tsType(kind, column, { ...options, datesAsDate: true });
      lines.push(`  ${decorator}\n  ${tsKey(prop)}!: ${type}${column.nullable ? ' | null' : ''};`);
    }
    for (const relation of relations.filter((r) => r.from === table)) {
      const decorator = relation.oneToOne ? 'OneToOne' : 'ManyToOne';
      imports.add(decorator);
      imports.add('JoinColumn');
      const target = className(relation.to, options);
      const back = `(${toCamelCase(target)}) => ${toCamelCase(target)}.${relation.backName}`;
      const join =
        relation.columns.length === 1
          ? `{ name: ${JSON.stringify(relation.columns[0])} }`
          : `[${relation.columns.map((c, i) => `{ name: ${JSON.stringify(c)}, referencedColumnName: ${JSON.stringify(relation.refColumns[i] ?? c)} }`).join(', ')}]`;
      lines.push(`  @${decorator}(() => ${target}, ${back})\n  @JoinColumn(${join})\n  ${relation.fieldName}!: ${target};`);
    }
    for (const relation of relations.filter((r) => r.to === table)) {
      const decorator = relation.oneToOne ? 'OneToOne' : 'OneToMany';
      imports.add(decorator);
      const source = className(relation.from, options);
      lines.push(`  @${decorator}(() => ${source}, (${toCamelCase(source)}) => ${toCamelCase(source)}.${relation.fieldName})\n  ${relation.backName}!: ${source}${relation.oneToOne ? '' : '[]'};`);
    }
    return `@Entity(${JSON.stringify(table.name)})\nexport class ${name} {\n${lines.join('\n\n')}\n}`;
  });
  return `import { ${[...imports].sort().join(', ')} } from 'typeorm';\n\n${blocks.join('\n\n')}`;
}

// -------------------------------------------------------------------------------------------------
// Java (JPA) & C# (EF Core)
// -------------------------------------------------------------------------------------------------

function javaType(kind: ColumnKind, column: DdlColumn, imports: Set<string>): string {
  switch (kind) {
    case 'string':
    case 'text':
    case 'enum':
      return 'String';
    case 'uuid':
      imports.add('java.util.UUID');
      return 'UUID';
    case 'int':
      return 'Integer';
    case 'bigint':
      return 'Long';
    case 'float':
      return 'Double';
    case 'decimal':
      imports.add('java.math.BigDecimal');
      return 'BigDecimal';
    case 'boolean':
      return 'Boolean';
    case 'date':
      imports.add('java.time.LocalDate');
      return 'LocalDate';
    case 'time':
      imports.add('java.time.LocalTime');
      return 'LocalTime';
    case 'datetime':
      if (/with time zone|timestamptz|datetimeoffset/.test(column.baseType)) {
        imports.add('java.time.OffsetDateTime');
        return 'OffsetDateTime';
      }
      imports.add('java.time.LocalDateTime');
      return 'LocalDateTime';
    case 'binary':
      return 'byte[]';
    default:
      return 'String';
  }
}

function generateJava(tables: readonly DdlTable[], options: GeneratorOptions): string {
  const relations = options.relations ? buildRelations(tables, options) : [];
  const imports = new Set<string>(['jakarta.persistence.*']);
  const classes = tables.map((table) => {
    const name = className(table, options);
    const fields: string[] = [];
    const accessors: string[] = [];
    const addAccessor = (type: string, prop: string) => {
      const cap = prop.charAt(0).toUpperCase() + prop.slice(1);
      accessors.push(`    public ${type} get${cap}() { return ${prop}; }\n    public void set${cap}(${type} ${prop}) { this.${prop} = ${prop}; }`);
    };
    const fkColumns = new Set(relations.filter((r) => r.from === table).flatMap((r) => r.columns));
    for (const column of table.columns) {
      const kind = columnKind(column);
      let type = javaType(kind, column, imports);
      if (column.isArray) {
        imports.add('java.util.List');
        type = `List<${type}>`;
      }
      const prop = toCamelCase(column.name);
      const annotations: string[] = [];
      if (column.primaryKey) annotations.push('@Id');
      if (column.primaryKey && column.autoIncrement) annotations.push(kind === 'uuid' ? '@GeneratedValue(strategy = GenerationType.UUID)' : '@GeneratedValue(strategy = GenerationType.IDENTITY)');
      const colAttrs = [`name = ${quoteJava(column.name)}`];
      if (!column.nullable && !column.primaryKey) colAttrs.push('nullable = false');
      if (column.unique && !column.primaryKey) colAttrs.push('unique = true');
      if (column.length && kind === 'string') colAttrs.push(`length = ${column.length}`);
      if (column.precision !== null) colAttrs.push(`precision = ${column.precision}`);
      if (column.scale !== null) colAttrs.push(`scale = ${column.scale}`);
      if (fkColumns.has(column.name)) colAttrs.push('insertable = false', 'updatable = false');
      if (kind === 'text') annotations.push('@Lob');
      annotations.push(`@Column(${colAttrs.join(', ')})`);
      fields.push(`    ${annotations.join('\n    ')}\n    private ${type} ${prop};`);
      addAccessor(type, prop);
    }
    for (const relation of relations.filter((r) => r.from === table)) {
      const target = className(relation.to, options);
      const join = relation.columns.length === 1 ? `@JoinColumn(name = ${quoteJava(relation.columns[0] ?? '')})` : `@JoinColumns({${relation.columns.map((c, i) => `@JoinColumn(name = ${quoteJava(c)}, referencedColumnName = ${quoteJava(relation.refColumns[i] ?? c)})`).join(', ')}})`;
      fields.push(`    @${relation.oneToOne ? 'OneToOne' : 'ManyToOne'}(fetch = FetchType.LAZY)\n    ${join}\n    private ${target} ${relation.fieldName};`);
      addAccessor(target, relation.fieldName);
    }
    for (const relation of relations.filter((r) => r.to === table)) {
      const source = className(relation.from, options);
      if (relation.oneToOne) {
        fields.push(`    @OneToOne(mappedBy = ${quoteJava(relation.fieldName)})\n    private ${source} ${relation.backName};`);
        addAccessor(source, relation.backName);
      } else {
        imports.add('java.util.List');
        imports.add('java.util.ArrayList');
        fields.push(`    @OneToMany(mappedBy = ${quoteJava(relation.fieldName)})\n    private List<${source}> ${relation.backName} = new ArrayList<>();`);
        addAccessor(`List<${source}>`, relation.backName);
      }
    }
    const idNote = table.primaryKey.length > 1 ? `// Composite primary key (${table.primaryKey.join(', ')}): consider an @EmbeddedId/@IdClass.\n` : '';
    return `${idNote}@Entity\n@Table(name = ${quoteJava(table.name)})\npublic class ${name} {\n\n${fields.join('\n\n')}\n\n${accessors.join('\n\n')}\n}`;
  });
  const importLines = [...imports].sort().map((i) => `import ${i};`).join('\n');
  return `${importLines}\n\n${classes.join('\n\n')}`;
}

function csharpType(kind: ColumnKind, column: DdlColumn): { type: string; reference: boolean } {
  switch (kind) {
    case 'string':
    case 'text':
    case 'enum':
      return { type: 'string', reference: true };
    case 'uuid':
      return { type: 'Guid', reference: false };
    case 'int':
      return { type: column.unsigned ? 'uint' : 'int', reference: false };
    case 'bigint':
      return { type: column.unsigned ? 'ulong' : 'long', reference: false };
    case 'float':
      return { type: 'double', reference: false };
    case 'decimal':
      return { type: 'decimal', reference: false };
    case 'boolean':
      return { type: 'bool', reference: false };
    case 'date':
      return { type: 'DateOnly', reference: false };
    case 'time':
      return { type: 'TimeOnly', reference: false };
    case 'datetime':
      return { type: /with time zone|timestamptz|datetimeoffset/.test(column.baseType) ? 'DateTimeOffset' : 'DateTime', reference: false };
    case 'binary':
      return { type: 'byte[]', reference: true };
    default:
      return { type: 'string', reference: true };
  }
}

function generateCSharp(tables: readonly DdlTable[], options: GeneratorOptions): string {
  const relations = options.relations ? buildRelations(tables, options) : [];
  const classes = tables.map((table) => {
    const name = className(table, options);
    const props: string[] = [];
    for (const column of table.columns) {
      const kind = columnKind(column);
      const { type, reference } = csharpType(kind, column);
      let finalType = column.isArray ? `List<${type}>` : type;
      const isReference = reference || column.isArray;
      if (column.nullable) finalType += '?';
      let prop = toPascalCase(column.name);
      if (prop === name) prop = `${prop}Value`; // member names cannot equal the enclosing type
      const attrs: string[] = [];
      if (column.primaryKey && table.primaryKey.length === 1) attrs.push('[Key]');
      if (column.primaryKey && column.autoIncrement) attrs.push('[DatabaseGenerated(DatabaseGeneratedOption.Identity)]');
      attrs.push(`[Column(${JSON.stringify(column.name)})]`);
      if (!column.nullable && isReference) attrs.push('[Required]');
      if (column.length && kind === 'string') attrs.push(`[MaxLength(${column.length})]`);
      if (column.precision !== null) attrs.push(`[Precision(${column.precision}, ${column.scale ?? 0})]`);
      const init = !column.nullable && isReference ? (column.isArray ? ' = new();' : kind === 'binary' ? ' = [];' : ' = string.Empty;') : '';
      props.push(`    ${attrs.join('\n    ')}\n    public ${finalType} ${prop} { get; set; }${init}`);
    }
    for (const relation of relations.filter((r) => r.from === table)) {
      const target = className(relation.to, options);
      const fk = relation.columns.map((c) => toPascalCase(c)).join(', ');
      props.push(`    [ForeignKey(${JSON.stringify(fk)})]\n    public ${target}? ${toPascalCase(relation.fieldName)} { get; set; }`);
    }
    for (const relation of relations.filter((r) => r.to === table)) {
      const source = className(relation.from, options);
      props.push(relation.oneToOne ? `    public ${source}? ${toPascalCase(relation.backName)} { get; set; }` : `    public List<${source}> ${toPascalCase(relation.backName)} { get; set; } = new();`);
    }
    const composite = table.primaryKey.length > 1 ? `[PrimaryKey(${table.primaryKey.map((c) => `nameof(${toPascalCase(c)})`).join(', ')})]\n` : '';
    return `${composite}[Table(${JSON.stringify(table.name)})]\npublic class ${name}\n{\n${props.join('\n\n')}\n}`;
  });
  return `using System.ComponentModel.DataAnnotations;\nusing System.ComponentModel.DataAnnotations.Schema;\nusing Microsoft.EntityFrameworkCore;\n\n#nullable enable\n\n${classes.join('\n\n')}`;
}

// -------------------------------------------------------------------------------------------------

export function generateFromTables(tables: readonly DdlTable[], target: Target, options: GeneratorOptions = DEFAULT_OPTIONS): string {
  if (tables.length === 0) return '';
  switch (target) {
    case 'typescript':
      return generateTypeScript(tables, options);
    case 'zod':
      return generateZod(tables, options);
    case 'prisma':
      return generatePrisma(tables, options);
    case 'typeorm':
      return generateTypeOrm(tables, options);
    case 'java':
      return generateJava(tables, options);
    case 'csharp':
      return generateCSharp(tables, options);
  }
}

export function generate(ddl: string, target: Target, options: GeneratorOptions = DEFAULT_OPTIONS): GenerateResult {
  const parsed = parseDdl(ddl);
  return { code: generateFromTables(parsed.tables, target, options), tableCount: parsed.tables.length, errors: parsed.errors };
}

export { SAMPLE_DDL } from '@/lib/sql-ddl';
