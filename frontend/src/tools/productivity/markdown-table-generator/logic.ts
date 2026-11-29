/**
 * Pure CSV/TSV quoted-field parser and Markdown / HTML / CSV table serializer.
 */

export type ColumnAlignment = 'left' | 'center' | 'right';
export type TableOutputFormat = 'markdown' | 'html' | 'csv';

export interface TableModel {
  headers: string[];
  alignments: ColumnAlignment[];
  rows: string[][];
}

export const SAMPLE_CSV_IMPORT = `Feature,Plan,Monthly Price
"Local Browser Tools",Free,"$0"
"Sync & Cloud Workers","Pro ""Team""",$12`;

export function createInitialTable(): TableModel {
  return {
    headers: ['Feature', 'Status', 'Notes'],
    alignments: ['left', 'center', 'left'],
    rows: [
      ['Auto-registry', 'Done', 'Zero manual wiring'],
      ['CodeEditor', 'Done', 'Lazy grammar chunks'],
    ],
  };
}

/**
 * RFC 4180-compatible CSV/TSV parser supporting quoted commas, tabs, `""` escapes, and newlines.
 */
export function parseDelimitedTable(raw: string): { table: TableModel | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { table: null, error: null };
  }

  // Auto-detect tab vs comma on the first line outside quotes
  let delimiter = ',';
  const firstLine = trimmed.split(/\r?\n/)[0] ?? '';
  if (firstLine.includes('\t')) {
    delimiter = '\t';
  }

  const parsedRows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inQuotes) {
      if (ch === '"') {
        if (trimmed[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && trimmed[i + 1] === '\n') i += 1;
      currentRow.push(field.trim());
      parsedRows.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    return { table: null, error: 'Unclosed double quote in pasted CSV/TSV input.' };
  }

  currentRow.push(field.trim());
  parsedRows.push(currentRow);

  const nonEmpty = parsedRows.filter((r) => r.some((cell) => cell.length > 0));
  if (nonEmpty.length === 0) {
    return { table: null, error: 'No table cells found in input.' };
  }

  const colCount = Math.max(1, ...nonEmpty.map((r) => r.length));
  const normalizeRow = (r: string[]) =>
    Array.from({ length: colCount }, (_, idx) => r[idx] ?? '');

  const first = nonEmpty[0] ?? ['Column 1'];
  const headers = normalizeRow(first).map((h, i) => h || `Column ${i + 1}`);
  const rows = nonEmpty.slice(1).map(normalizeRow);

  return {
    table: {
      headers,
      alignments: Array.from({ length: colCount }, () => 'left' as ColumnAlignment),
      rows: rows.length > 0 ? rows : [Array.from({ length: colCount }, () => '')],
    },
    error: null,
  };
}

function escapeMarkdownCell(val: string): string {
  return val.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(val: string): string {
  if (/[",\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function formatTableOutput(table: TableModel, format: TableOutputFormat): string {
  const colCount = table.headers.length;
  if (colCount === 0) return '';

  if (format === 'markdown') {
    const escapedHeaders = table.headers.map(escapeMarkdownCell);
    const escapedRows = table.rows.map((r) =>
      Array.from({ length: colCount }, (_, c) => escapeMarkdownCell(r[c] ?? '')),
    );

    const widths = Array.from({ length: colCount }, (_, c) => {
      const headerLen = (escapedHeaders[c] ?? '').length;
      const maxRowLen = Math.max(0, ...escapedRows.map((r) => (r[c] ?? '').length));
      return Math.max(3, headerLen, maxRowLen);
    });

    const padCell = (text: string, width: number, align: ColumnAlignment): string => {
      const diff = Math.max(0, width - text.length);
      if (align === 'right') return `${' '.repeat(diff)}${text}`;
      if (align === 'center') {
        const left = Math.floor(diff / 2);
        return `${' '.repeat(left)}${text}${' '.repeat(diff - left)}`;
      }
      return `${text}${' '.repeat(diff)}`;
    };

    const headerLine = `| ${escapedHeaders
      .map((h, c) => padCell(h, widths[c] ?? 3, table.alignments[c] ?? 'left'))
      .join(' | ')} |`;

    const dividerLine = `| ${widths
      .map((w, c) => {
        const align = table.alignments[c] ?? 'left';
        if (align === 'center') return `:${'-'.repeat(Math.max(1, w - 2))}:`;
        if (align === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
        return '-'.repeat(w);
      })
      .join(' | ')} |`;

    const bodyLines = escapedRows.map(
      (row) =>
        `| ${row
          .map((cell, c) => padCell(cell, widths[c] ?? 3, table.alignments[c] ?? 'left'))
          .join(' | ')} |`,
    );

    return [headerLine, dividerLine, ...bodyLines].join('\n');
  }

  if (format === 'html') {
    const alignAttr = (align: ColumnAlignment) =>
      align === 'left' ? '' : ` style="text-align: ${align};"`;

    const ths = table.headers
      .map((h, c) => `      <th${alignAttr(table.alignments[c] ?? 'left')}>${escapeHtml(h)}</th>`)
      .join('\n');

    const trs = table.rows
      .map((row) => {
        const tds = Array.from({ length: colCount }, (_, c) => {
          const val = row[c] ?? '';
          return `      <td${alignAttr(table.alignments[c] ?? 'left')}>${escapeHtml(val)}</td>`;
        }).join('\n');
        return `    <tr>\n${tds}\n    </tr>`;
      })
      .join('\n');

    return `<table>\n  <thead>\n    <tr>\n${ths}\n    </tr>\n  </thead>\n  <tbody>\n${trs}\n  </tbody>\n</table>`;
  }

  // CSV
  const lines = [
    table.headers.map(escapeCsvCell).join(','),
    ...table.rows.map((r) =>
      Array.from({ length: colCount }, (_, c) => escapeCsvCell(r[c] ?? '')).join(','),
    ),
  ];
  return lines.join('\n');
}
