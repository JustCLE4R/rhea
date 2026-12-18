/**
 * Pure, zero-dependency language metadata and filename detector for `CodeEditor`.
 * Kept free of `@codemirror/*` imports so wrapper components and tests stay tiny.
 */
export type CodeLanguage =
  | 'plain'
  | 'json'
  | 'sql'
  | 'xml'
  | 'html'
  | 'yaml'
  | 'toml'
  | 'csv'
  | 'typescript'
  | 'javascript'
  | 'markdown'
  | 'env'
  | 'css'
  | 'java'
  | 'csharp'
  | 'prisma'
  | 'ini';

export type SqlEditorDialect = 'postgresql' | 'mysql' | 'sqlite' | 'sql';

export const LANGUAGE_LABELS: Record<CodeLanguage, string> = {
  plain: 'TEXT',
  json: 'JSON',
  sql: 'SQL',
  xml: 'XML',
  html: 'HTML',
  yaml: 'YAML',
  toml: 'TOML',
  csv: 'CSV',
  typescript: 'TS',
  javascript: 'JS',
  markdown: 'MD',
  env: 'ENV',
  css: 'CSS',
  java: 'JAVA',
  csharp: 'C#',
  prisma: 'PRISMA',
  ini: 'INI',
};

const EXTENSION_MAP: Record<string, CodeLanguage> = {
  json: 'json',
  jsonc: 'json',
  geojson: 'json',
  har: 'json',
  sql: 'sql',
  xml: 'xml',
  svg: 'xml',
  xhtml: 'xml',
  rss: 'xml',
  atom: 'xml',
  plist: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  html: 'html',
  htm: 'html',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  csv: 'csv',
  tsv: 'csv',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  env: 'env',
  css: 'css',
  scss: 'css',
  less: 'css',
  java: 'java',
  cs: 'csharp',
  prisma: 'prisma',
  ini: 'ini',
  conf: 'ini',
  service: 'ini',
  timer: 'ini',
  socket: 'ini',
  path: 'ini',
};

/**
 * Infers a `CodeLanguage` from a file name or path (e.g. `query.sql`, `.env.example`, `icon.svg`).
 * Falls back to `'plain'` when the extension is unknown.
 */
export function detectLanguageFromFilename(filename: string): CodeLanguage {
  const normalized = filename.trim().replace(/\\/g, '/');
  const basename = (normalized.split('/').pop() ?? '').toLowerCase();
  if (basename === '') return 'plain';

  // Handle `.env`, `.env.local`, `.env.example`, `app.env`, etc.
  if (basename === '.env' || basename.startsWith('.env.') || basename.endsWith('.env')) {
    return 'env';
  }

  const lastDot = basename.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === basename.length - 1) return 'plain';

  const ext = basename.slice(lastDot + 1);
  return EXTENSION_MAP[ext] ?? 'plain';
}
