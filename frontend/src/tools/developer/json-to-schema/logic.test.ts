import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCHEMA_OPTIONS,
  SAMPLE_JSON,
  generateSchema,
  inferType,
  mergeTypes,
  toPascalCase,
  type SchemaOptions,
} from './logic';

const ts = (overrides: Partial<SchemaOptions> = {}): SchemaOptions => ({ ...DEFAULT_SCHEMA_OPTIONS, ...overrides });
const zod = (overrides: Partial<SchemaOptions> = {}): SchemaOptions => ts({ mode: 'zod', ...overrides });

describe('generateSchema: TypeScript', () => {
  it('generates a flat interface', () => {
    expect(generateSchema('{"id":1,"name":"x","ok":true}', ts()).output).toBe(
      'export interface Root {\n  id: number;\n  name: string;\n  ok: boolean;\n}\n',
    );
  });

  it('names nested objects after their keys and singularises array items', () => {
    const { output } = generateSchema('{"address":{"city":"x"},"projects":[{"title":"a"}]}', ts());
    expect(output).toContain('address: Address;');
    expect(output).toContain('projects: Project[];');
    expect(output).toContain('export interface Address {\n  city: string;\n}');
    expect(output).toContain('export interface Project {\n  title: string;\n}');
    expect(output.indexOf('interface Root')).toBeLessThan(output.indexOf('interface Address'));
  });

  it('infers optional fields from arrays of objects', () => {
    const { output } = generateSchema('[{"a":1,"b":2},{"a":3}]', ts({ rootName: 'Row' }));
    expect(output).toContain('export type Row = RowItem[];');
    expect(output).toContain('  a: number;\n  b?: number;');
  });

  it('keeps fields required when optional inference is off', () => {
    expect(generateSchema('[{"a":1,"b":2},{"a":3}]', ts({ inferOptional: false })).output).toContain('  b: number;');
  });

  it('emits nullable unions and null-only fields', () => {
    const { output } = generateSchema('{"items":[{"v":1},{"v":null}],"n":null}', ts());
    expect(output).toContain('v: number | null;');
    expect(output).toContain('n: null;');
  });

  it('turns nulls into optional fields when keepNull is off', () => {
    const { output } = generateSchema('{"items":[{"v":1},{"v":null}],"n":null}', ts({ keepNull: false }));
    expect(output).toContain('v?: number;');
    expect(output).toContain('n?: unknown;');
  });

  it('builds unions for mixed arrays and parenthesises them', () => {
    expect(generateSchema('{"mixed":[1,"a",true]}', ts()).output).toContain('mixed: (number | string | boolean)[];');
  });

  it('uses unknown[] for empty arrays and quotes invalid identifiers', () => {
    const { output } = generateSchema('{"list":[],"first-name":"x","1st":2}', ts());
    expect(output).toContain('list: unknown[];');
    expect(output).toContain('"first-name": string;');
    expect(output).toContain('"1st": number;');
  });

  it('deduplicates type names', () => {
    const { output } = generateSchema('{"a":{"item":{"x":1}},"b":{"item":{"y":2}}}', ts());
    expect(output).toContain('export interface Item {');
    expect(output).toContain('export interface Item2 {');
  });

  it('sanitises the root name and handles primitive roots', () => {
    expect(generateSchema('{"a":1}', ts({ rootName: 'user profile' })).output).toContain('export interface UserProfile');
    expect(generateSchema('"text"', ts()).output).toBe('export type Root = string;\n');
  });
});

describe('generateSchema: Zod', () => {
  it('declares children before parents and exports inferred types', () => {
    const { output } = generateSchema('{"address":{"city":"x"},"tags":["a"]}', zod({ rootName: 'User' }));
    expect(output.startsWith("import { z } from 'zod';")).toBe(true);
    expect(output.indexOf('addressSchema = z.object')).toBeLessThan(output.indexOf('userSchema = z.object'));
    expect(output).toContain('  address: addressSchema,');
    expect(output).toContain('  tags: z.array(z.string()),');
    expect(output).toContain('export type User = z.infer<typeof userSchema>;');
    expect(output).toContain('export type Address = z.infer<typeof addressSchema>;');
  });

  it('applies nullable and optional modifiers', () => {
    const { output } = generateSchema('[{"a":1,"b":null},{"a":null}]', zod());
    expect(output).toContain('a: z.number().nullable(),');
    expect(output).toContain('b: z.null().optional(),');
    expect(output).toContain('export const rootSchema = z.array(rootItemSchema);');
  });

  it('emits z.union for mixed types', () => {
    expect(generateSchema('{"v":[1,"a"]}', zod()).output).toContain('v: z.array(z.union([z.number(), z.string()])),');
  });

  it('handles the bundled sample', () => {
    const { output, error } = generateSchema(SAMPLE_JSON, zod());
    expect(error).toBeNull();
    expect(output).toContain('url: z.string().optional(),');
    expect(output).toContain('manager: z.null(),');
  });
});

describe('errors & helpers', () => {
  it('returns empty output for empty input', () => {
    expect(generateSchema('  ')).toEqual({ output: '', error: null });
  });

  it('reports invalid JSON', () => {
    expect(generateSchema('{"a":}').error).toMatch(/^Invalid JSON/);
  });

  it('converts names to PascalCase', () => {
    expect(toPascalCase('first_name')).toBe('FirstName');
    expect(toPascalCase('userID')).toBe('UserID');
    expect(toPascalCase('9lives')).toBe('T9lives');
    expect(toPascalCase('---')).toBe('Type');
  });

  it('merges types', () => {
    expect(mergeTypes(inferType(1), inferType(2))).toEqual({ kind: 'number' });
    expect(mergeTypes(inferType(1), inferType('a'))).toEqual({ kind: 'union', types: [{ kind: 'number' }, { kind: 'string' }] });
  });
});
