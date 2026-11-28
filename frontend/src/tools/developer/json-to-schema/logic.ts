export type OutputMode = 'typescript' | 'zod';

export interface SchemaOptions {
  mode: OutputMode;
  /** Name of the root type, e.g. `User`. Sanitised to PascalCase. */
  rootName: string;
  /** Keys missing from some objects in an array become optional. */
  inferOptional: boolean;
  /** Keep `null` in types (`T | null` / `.nullable()`); when false, null makes the field optional instead. */
  keepNull: boolean;
}

export interface SchemaResult {
  output: string;
  error: string | null;
}

export const DEFAULT_SCHEMA_OPTIONS: SchemaOptions = {
  mode: 'typescript',
  rootName: 'Root',
  inferOptional: true,
  keepNull: true,
};

export const SAMPLE_JSON = `{
  "id": 42,
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "active": true,
  "manager": null,
  "address": { "city": "London", "zip": "N1" },
  "tags": ["admin", "early-adopter"],
  "projects": [
    { "title": "Analytical Engine", "year": 1843, "url": "https://example.com" },
    { "title": "Notes", "year": 1842 }
  ]
}`;

// ---------------------------------------------------------------------------
// Type model + inference
// ---------------------------------------------------------------------------

interface Field {
  type: TypeNode;
  optional: boolean;
}

export type TypeNode =
  | { kind: 'string' | 'number' | 'boolean' | 'null' | 'unknown' }
  | { kind: 'array'; item: TypeNode }
  | { kind: 'object'; fields: Map<string, Field> }
  | { kind: 'union'; types: TypeNode[] };

const UNKNOWN: TypeNode = { kind: 'unknown' };

export function inferType(value: unknown, inferOptional = true): TypeNode {
  if (value === null) return { kind: 'null' };
  if (Array.isArray(value)) {
    return {
      kind: 'array',
      item: value.reduce<TypeNode>((acc, item) => mergeTypes(acc, inferType(item, inferOptional), inferOptional), UNKNOWN),
    };
  }
  switch (typeof value) {
    case 'string':
      return { kind: 'string' };
    case 'number':
      return { kind: 'number' };
    case 'boolean':
      return { kind: 'boolean' };
    case 'object': {
      const fields = new Map<string, Field>();
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        fields.set(key, { type: inferType(child, inferOptional), optional: false });
      }
      return { kind: 'object', fields };
    }
    default:
      return UNKNOWN;
  }
}

function members(node: TypeNode): TypeNode[] {
  return node.kind === 'union' ? node.types : [node];
}

function mergeObjects(
  a: Extract<TypeNode, { kind: 'object' }>,
  b: Extract<TypeNode, { kind: 'object' }>,
  inferOptional: boolean,
): TypeNode {
  const fields = new Map<string, Field>();
  for (const key of new Set([...a.fields.keys(), ...b.fields.keys()])) {
    const fa = a.fields.get(key);
    const fb = b.fields.get(key);
    if (fa && fb) {
      fields.set(key, { type: mergeTypes(fa.type, fb.type, inferOptional), optional: fa.optional || fb.optional });
    } else {
      const present = (fa ?? fb) as Field;
      fields.set(key, { type: present.type, optional: inferOptional || present.optional });
    }
  }
  return { kind: 'object', fields };
}

/** Merges two inferred types: same kinds collapse, objects merge fields, different kinds form a union. */
export function mergeTypes(a: TypeNode, b: TypeNode, inferOptional = true): TypeNode {
  if (a.kind === 'unknown') return b;
  if (b.kind === 'unknown') return a;
  const result: TypeNode[] = [];
  for (const candidate of [...members(a), ...members(b)]) {
    const index = result.findIndex((existing) => existing.kind === candidate.kind);
    const existing = result[index];
    if (!existing) {
      result.push(candidate);
    } else if (existing.kind === 'object' && candidate.kind === 'object') {
      result[index] = mergeObjects(existing, candidate, inferOptional);
    } else if (existing.kind === 'array' && candidate.kind === 'array') {
      result[index] = { kind: 'array', item: mergeTypes(existing.item, candidate.item, inferOptional) };
    }
  }
  return result.length === 1 ? (result[0] as TypeNode) : { kind: 'union', types: result };
}

// ---------------------------------------------------------------------------
// Naming helpers
// ---------------------------------------------------------------------------

export function toPascalCase(text: string): string {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const pascal = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  if (!pascal) return 'Type';
  return /^[0-9]/.test(pascal) ? `T${pascal}` : pascal;
}

function singularize(word: string): string {
  if (/ies$/i.test(word)) return word.replace(/ies$/i, 'y');
  if (/(ss|us)$/i.test(word)) return word;
  if (/s$/i.test(word) && word.length > 1) return word.slice(0, -1);
  return `${word}Item`;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function propertyKey(key: string): string {
  return IDENTIFIER.test(key) ? key : JSON.stringify(key);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Emitters
// ---------------------------------------------------------------------------

interface Declaration {
  name: string;
  body: string;
}

class Emitter {
  private readonly used = new Set<string>();
  private readonly options: SchemaOptions;
  readonly declarations: Declaration[] = [];

  constructor(options: SchemaOptions) {
    this.options = options;
  }

  uniqueName(base: string): string {
    let name = toPascalCase(base);
    let counter = 2;
    while (this.used.has(name)) name = `${toPascalCase(base)}${counter++}`;
    this.used.add(name);
    return name;
  }

  /** Splits a type into its non-null part and whether it contained null. */
  private splitNull(node: TypeNode): { type: TypeNode | null; hasNull: boolean } {
    if (node.kind === 'null') return { type: null, hasNull: true };
    if (node.kind !== 'union') return { type: node, hasNull: false };
    const rest = node.types.filter((member) => member.kind !== 'null');
    const hasNull = rest.length !== node.types.length;
    if (rest.length === 0) return { type: null, hasNull };
    return { type: rest.length === 1 ? (rest[0] as TypeNode) : { kind: 'union', types: rest }, hasNull };
  }

  /** Emits an object declaration and returns its name. Parents are recorded before children. */
  private declareObject(node: Extract<TypeNode, { kind: 'object' }>, nameHint: string): string {
    const name = this.uniqueName(nameHint);
    const slot = this.declarations.length;
    this.declarations.push({ name, body: '' });
    const lines: string[] = [];
    for (const [key, field] of node.fields) {
      const { type, hasNull } = this.splitNull(field.type);
      const nullAsOptional = hasNull && !this.options.keepNull;
      const optional = field.optional || nullAsOptional;
      const base = type ? this.render(type, key) : this.options.mode === 'zod' ? 'z.unknown()' : 'unknown';
      const nullable = hasNull && this.options.keepNull && type !== null;
      const onlyNull = hasNull && this.options.keepNull && type === null;
      if (this.options.mode === 'typescript') {
        const tsType = onlyNull ? 'null' : nullable ? `${base} | null` : base;
        lines.push(`  ${propertyKey(key)}${optional ? '?' : ''}: ${tsType};`);
      } else {
        let schema = onlyNull ? 'z.null()' : base;
        if (nullable) schema += '.nullable()';
        if (optional) schema += '.optional()';
        lines.push(`  ${propertyKey(key)}: ${schema},`);
      }
    }
    const entry = this.declarations[slot] as Declaration;
    entry.body =
      this.options.mode === 'typescript'
        ? `export interface ${name} {\n${lines.join('\n')}${lines.length ? '\n' : ''}}`
        : `export const ${lowerFirst(name)}Schema = z.object({\n${lines.join('\n')}${lines.length ? '\n' : ''}});`;
    return this.options.mode === 'typescript' ? name : `${lowerFirst(name)}Schema`;
  }

  render(node: TypeNode, nameHint: string): string {
    const ts = this.options.mode === 'typescript';
    switch (node.kind) {
      case 'string':
      case 'number':
      case 'boolean':
        return ts ? node.kind : `z.${node.kind}()`;
      case 'null':
        return ts ? 'null' : 'z.null()';
      case 'unknown':
        return ts ? 'unknown' : 'z.unknown()';
      case 'object':
        return this.declareObject(node, nameHint);
      case 'array': {
        const item = this.render(node.item, singularize(nameHint));
        if (!ts) return `z.array(${item})`;
        return node.item.kind === 'union' ? `(${item})[]` : `${item}[]`;
      }
      case 'union': {
        const parts = node.types.map((member) => this.render(member, nameHint));
        return ts ? parts.join(' | ') : `z.union([${parts.join(', ')}])`;
      }
    }
  }
}

/** Generates TypeScript interfaces or Zod schemas from a parsed JSON value. */
export function generateFromValue(value: unknown, options: SchemaOptions = DEFAULT_SCHEMA_OPTIONS): string {
  const emitter = new Emitter(options);
  const rootName = toPascalCase(options.rootName.trim() || 'Root');
  const root = inferType(value, options.inferOptional);
  const ts = options.mode === 'typescript';

  let rootAlias = '';
  if (root.kind === 'object') {
    emitter.render(root, rootName);
  } else {
    // Arrays singularise the hint for their item type ("Users" → "User", "Row" → "RowItem").
    const rendered = emitter.render(root, rootName);
    emitter.uniqueName(rootName);
    rootAlias = ts
      ? `export type ${rootName} = ${rendered};`
      : `export const ${lowerFirst(rootName)}Schema = ${rendered};`;
  }

  const declarations = ts ? emitter.declarations : [...emitter.declarations].reverse();
  const blocks = declarations.map((declaration) => declaration.body);
  if (rootAlias) blocks[ts ? 'unshift' : 'push'](rootAlias);

  if (ts) return `${blocks.join('\n\n')}\n`;

  const typeExports = [
    ...(root.kind === 'object' ? [] : [rootName]),
    ...emitter.declarations.map((declaration) => declaration.name),
  ].map((name) => `export type ${name} = z.infer<typeof ${lowerFirst(name)}Schema>;`);
  return `import { z } from 'zod';\n\n${blocks.join('\n\n')}\n\n${typeExports.join('\n')}\n`;
}

/** Parses JSON text and generates code. Never throws. */
export function generateSchema(input: string, options: SchemaOptions = DEFAULT_SCHEMA_OPTIONS): SchemaResult {
  if (input.trim() === '') return { output: '', error: null };
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch (error) {
    return { output: '', error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  return { output: generateFromValue(value, options), error: null };
}
