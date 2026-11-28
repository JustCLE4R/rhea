export type RandomSource = (buffer: Uint32Array<ArrayBuffer>) => void;

export const cryptoRandomSource: RandomSource = (buffer) => {
  crypto.getRandomValues(buffer);
};

const UINT32_RANGE = 0x1_0000_0000;

function randomInt(maxExclusive: number, source: RandomSource): number {
  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  const buf = new Uint32Array(1);
  for (;;) {
    source(buf);
    const val = buf[0] ?? 0;
    if (val < limit) return val % maxExclusive;
  }
}

const LOREM_WORDS = [
  'lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'adipiscing', 'elit', 'sed', 'do',
  'eiusmod', 'tempor', 'incididunt', 'ut', 'labore', 'et', 'dolore', 'magna', 'aliqua', 'enim',
  'ad', 'minim', 'veniam', 'quis', 'nostrud', 'exercitation', 'ullamco', 'laboris', 'nisi',
  'aliquip', 'ex', 'ea', 'commodo', 'consequat', 'duis', 'aute', 'irure', 'in', 'reprehenderit',
  'voluptate', 'velit', 'esse', 'cillum', 'eu', 'fugiat', 'nulla', 'pariatur', 'excepteur', 'sint',
  'occaecat', 'cupidatat', 'non', 'proident', 'sunt', 'culpa', 'qui', 'officia', 'deserunt',
  'mollit', 'anim', 'id', 'est', 'laborum', 'vitae', 'elementum', 'curabitur', 'gravida', 'arcu',
  'ac', 'tortor', 'dignissim', 'convallis', 'aenean', 'posuere', 'sollicitudin', 'aliquam',
  'ultrices', 'sagittis', 'orci', 'scelerisque', 'purus', 'semper', 'eget', 'fermentum', 'iaculis',
];

const CLASSIC_OPENING = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';

export type LoremUnit = 'paragraphs' | 'sentences' | 'words';

export interface LoremOptions {
  unit: LoremUnit;
  count: number;
  startWithClassic: boolean;
}

export const DEFAULT_LOREM_OPTIONS: LoremOptions = {
  unit: 'paragraphs',
  count: 3,
  startWithClassic: true,
};

function buildSentence(wordLen: number, source: RandomSource): string {
  const words = Array.from(
    { length: wordLen },
    () => LOREM_WORDS[randomInt(LOREM_WORDS.length, source)] ?? 'lorem',
  );
  const first = words[0] ?? 'lorem';
  words[0] = first.charAt(0).toUpperCase() + first.slice(1);
  return `${words.join(' ')}.`;
}

export function generateLoremIpsum(
  options: LoremOptions = DEFAULT_LOREM_OPTIONS,
  source: RandomSource = cryptoRandomSource,
): string {
  const safeCount = Math.max(1, Math.min(200, Math.trunc(options.count)));

  if (options.unit === 'words') {
    const base = options.startWithClassic
      ? ['Lorem', 'ipsum', 'dolor', 'sit', 'amet']
      : [];
    while (base.length < safeCount) {
      base.push(LOREM_WORDS[randomInt(LOREM_WORDS.length, source)] ?? 'lorem');
    }
    return base.slice(0, safeCount).join(' ');
  }

  if (options.unit === 'sentences') {
    const sentences: string[] = [];
    for (let i = 0; i < safeCount; i += 1) {
      if (i === 0 && options.startWithClassic) {
        sentences.push(CLASSIC_OPENING);
      } else {
        sentences.push(buildSentence(8 + randomInt(8, source), source));
      }
    }
    return sentences.join(' ');
  }

  const paragraphs: string[] = [];
  for (let p = 0; p < Math.min(25, safeCount); p += 1) {
    const sentenceCount = 4 + randomInt(4, source);
    const sentences: string[] = [];
    for (let s = 0; s < sentenceCount; s += 1) {
      if (p === 0 && s === 0 && options.startWithClassic) {
        sentences.push(CLASSIC_OPENING);
      } else {
        sentences.push(buildSentence(8 + randomInt(9, source), source));
      }
    }
    paragraphs.push(sentences.join(' '));
  }
  return paragraphs.join('\n\n');
}

// ---------------------------------------------------------------------------
// Structured Mock Records
// ---------------------------------------------------------------------------

const FIRST_NAMES = [
  'Ada', 'Alan', 'Grace', 'Linus', 'Margaret', 'Ken', 'Barbara', 'Donald', 'Radia', 'Tim',
  'Elena', 'Mateo', 'Sora', 'Nadia', 'Liam', 'Maya', 'Tariq', 'Chloe', 'Hana', 'Lucas',
];
const LAST_NAMES = [
  'Lovelace', 'Turing', 'Hopper', 'Torvalds', 'Hamilton', 'Thompson', 'Liskov', 'Knuth',
  'Perlman', 'Berners', 'Reyes', 'Chen', 'Patel', 'Silva', 'Kim', 'Novak', 'Kowalski', 'Okafor',
];
const DOMAINS = ['example.com', 'acme.dev', 'northwind.io', 'globex.org', 'utilix.test'];
const ROLES = ['Engineer', 'Designer', 'Product Manager', 'Analyst', 'Admin', 'Security Lead'];
const COUNTRIES = ['US', 'DE', 'JP', 'GB', 'CA', 'ID', 'SG', 'NL', 'SE', 'AU'];

export type MockExportFormat = 'json' | 'csv' | 'sql';
export type MockFieldKey =
  | 'id'
  | 'fullName'
  | 'email'
  | 'role'
  | 'country'
  | 'active'
  | 'price'
  | 'createdAt';

export const ALL_MOCK_FIELDS: readonly { key: MockFieldKey; label: string }[] = [
  { key: 'id', label: 'UUID' },
  { key: 'fullName', label: 'Full name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  { key: 'country', label: 'Country' },
  { key: 'active', label: 'Active (bool)' },
  { key: 'price', label: 'Amount / price' },
  { key: 'createdAt', label: 'Created ISO date' },
];

export interface MockRecordsOptions {
  rowCount: number;
  format: MockExportFormat;
  tableName: string;
  fields: readonly MockFieldKey[];
}

export const DEFAULT_MOCK_RECORDS_OPTIONS: MockRecordsOptions = {
  rowCount: 10,
  format: 'json',
  tableName: 'users',
  fields: ['id', 'fullName', 'email', 'role', 'active', 'price', 'createdAt'],
};

function makeUuidV4(source: RandomSource): string {
  const words = new Uint32Array(4);
  source(words);
  const bytes = new Uint8Array(words.buffer);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function formatSqlValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  return `'${String(val).replace(/'/g, "''")}'`;
}

export interface MockRecordsResult {
  output: string;
  error: string | null;
}

/** Generates structured mock records formatted as JSON, CSV, or SQL INSERTs. Never throws. */
export function generateMockRecords(
  options: MockRecordsOptions = DEFAULT_MOCK_RECORDS_OPTIONS,
  source: RandomSource = cryptoRandomSource,
  referenceMs = 1_767_225_600_000,
): MockRecordsResult {
  if (!Number.isInteger(options.rowCount) || options.rowCount < 1 || options.rowCount > 100) {
    return { output: '', error: 'Row count must be between 1 and 100.' };
  }
  if (options.fields.length === 0) {
    return { output: '', error: 'Select at least one field to include.' };
  }
  const cleanTable = options.tableName.trim();
  if (options.format === 'sql' && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleanTable)) {
    return {
      output: '',
      error: 'SQL table name must start with a letter or underscore and contain only A–Z, 0–9, or _.',
    };
  }

  const rows: Record<string, string | number | boolean>[] = [];
  for (let i = 0; i < options.rowCount; i += 1) {
    const first = FIRST_NAMES[randomInt(FIRST_NAMES.length, source)] ?? 'Ada';
    const last = LAST_NAMES[randomInt(LAST_NAMES.length, source)] ?? 'Lovelace';
    const domain = DOMAINS[randomInt(DOMAINS.length, source)] ?? 'example.com';
    const record: Record<string, string | number | boolean> = {};

    for (const field of options.fields) {
      switch (field) {
        case 'id':
          record.id = makeUuidV4(source);
          break;
        case 'fullName':
          record.full_name = `${first} ${last}`;
          break;
        case 'email':
          record.email = `${first.toLowerCase()}.${last.toLowerCase()}${i + 1}@${domain}`;
          break;
        case 'role':
          record.role = ROLES[randomInt(ROLES.length, source)] ?? 'Engineer';
          break;
        case 'country':
          record.country = COUNTRIES[randomInt(COUNTRIES.length, source)] ?? 'US';
          break;
        case 'active':
          record.active = randomInt(4, source) !== 0;
          break;
        case 'price':
          record.amount = Number(((500 + randomInt(49_500, source)) / 100).toFixed(2));
          break;
        case 'createdAt': {
          const offsetMs = randomInt(90 * 86_400, source) * 1000;
          record.created_at = new Date(referenceMs - offsetMs).toISOString();
          break;
        }
      }
    }
    rows.push(record);
  }

  if (options.format === 'json') {
    return { output: JSON.stringify(rows, null, 2), error: null };
  }

  const columns = Object.keys(rows[0] ?? {});
  if (options.format === 'csv') {
    const header = columns.join(',');
    const body = rows.map((row) => columns.map((col) => escapeCsvCell(row[col])).join(','));
    return { output: [header, ...body].join('\n'), error: null };
  }

  // SQL INSERT statements
  const colList = columns.join(', ');
  const valueTuples = rows.map(
    (row) => `  (${columns.map((col) => formatSqlValue(row[col])).join(', ')})`,
  );
  const sql = `INSERT INTO ${cleanTable} (${colList})\nVALUES\n${valueTuples.join(',\n')};\n`;
  return { output: sql, error: null };
}
