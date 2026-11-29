import { describe, expect, it } from 'vitest';
import {
  SAMPLE_CSV_IMPORT,
  createInitialTable,
  formatTableOutput,
  parseDelimitedTable,
} from './logic';

describe('markdown-table-generator logic', () => {
  it('parses quoted CSV and TSV inputs and rejects unclosed quotes cleanly', () => {
    expect(parseDelimitedTable('')).toEqual({ table: null, error: null });

    const parsed = parseDelimitedTable(SAMPLE_CSV_IMPORT);
    expect(parsed.error).toBeNull();
    expect(parsed.table?.headers).toEqual(['Feature', 'Plan', 'Monthly Price']);
    expect(parsed.table?.rows[1]).toEqual(['Sync & Cloud Workers', 'Pro "Team"', '$12']);

    const tsv = parseDelimitedTable('Name\tRole\nAlice\tEngineer');
    expect(tsv.table?.headers).toEqual(['Name', 'Role']);
    expect(tsv.table?.rows[0]).toEqual(['Alice', 'Engineer']);

    expect(parseDelimitedTable('"unclosed,cell').error).toMatch(/Unclosed double quote/i);
  });

  it('formats Markdown with alignments and pipe escaping, sanitized HTML tables, and RFC 4180 CSV', () => {
    const table = {
      ...createInitialTable(),
      headers: ['Item', 'Qty', 'Price'],
      alignments: ['left', 'center', 'right'] as ['left', 'center', 'right'],
      rows: [['A | B', '2', '$10,00']],
    };

    const md = formatTableOutput(table, 'markdown');
    expect(md).toContain('A \\| B');
    expect(md).toMatch(/\| -+ \| :-+: \| -+: \|/);

    const html = formatTableOutput(table, 'html');
    expect(html).toContain('style="text-align: center;"');
    expect(html).toContain('style="text-align: right;"');

    const csv = formatTableOutput(table, 'csv');
    expect(csv).toContain('"$10,00"');
  });
});
