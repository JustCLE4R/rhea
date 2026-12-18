import { StringStream, type StreamParser } from '@codemirror/language';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CodeEditor, detectLanguageFromFilename } from './CodeEditor';
import { loadLanguageExtension } from './language-loaders';
import { csharpStreamParser, javaStreamParser } from './languages/clike';
import { csvStreamParser } from './languages/csv';
import { envStreamParser } from './languages/env';
import { iniStreamParser } from './languages/ini';
import { prismaStreamParser } from './languages/prisma';
import { tomlStreamParser } from './languages/toml';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function tokenizeLines<S>(parser: StreamParser<S>, text: string): { token: string | null; text: string }[] {
  if (!parser.startState) throw new Error('Parser missing startState');
  const state = parser.startState(2);
  const results: { token: string | null; text: string }[] = [];
  for (const line of text.split('\n')) {
    const stream = new StringStream(line, 2, 2);
    while (!stream.eol()) {
      stream.start = stream.pos;
      const token = parser.token(stream, state);
      results.push({ token, text: stream.current() });
    }
  }
  return results;
}

describe('detectLanguageFromFilename', () => {
  it.each([
    ['data.json', 'json'],
    ['tsconfig.JSONC', 'json'],
    ['query.sql', 'sql'],
    ['catalog.xml', 'xml'],
    ['logo.svg', 'xml'],
    ['index.html', 'html'],
    ['docker-compose.yml', 'yaml'],
    ['config.yaml', 'yaml'],
    ['Cargo.toml', 'toml'],
    ['export.csv', 'csv'],
    ['types.ts', 'typescript'],
    ['Component.tsx', 'typescript'],
    ['script.js', 'javascript'],
    ['README.md', 'markdown'],
    ['.env', 'env'],
    ['.env.example', 'env'],
    ['config/production.env', 'env'],
    ['styles.css', 'css'],
    ['settings.ini', 'ini'],
    ['nginx.conf', 'ini'],
    ['ssh.service', 'ini'],
    ['backup.timer', 'ini'],
    ['docker.socket', 'ini'],
    ['watch.path', 'ini'],
    ['notes.txt', 'plain'],
    ['archive.tar.gz', 'plain'],
    ['', 'plain'],
  ] as const)('maps %j -> %s', (filename, expected) => {
    expect(detectLanguageFromFilename(filename)).toBe(expected);
  });
});

describe('custom stream tokenizers', () => {
  it('tokenizes .env comments, export keyword, keys, operators, booleans, numbers, and strings', () => {
    const tokens = tokenizeLines(
      envStreamParser,
      '# Database\nexport DB_PORT=5432 # default\nDEBUG=true\nAPI_KEY="sk_${ENV}"',
    );
    expect(tokens.some((t) => t.token === 'comment' && t.text === '# Database')).toBe(true);
    expect(tokens.some((t) => t.token === 'keyword' && t.text === 'export')).toBe(true);
    expect(tokens.some((t) => t.token === 'property' && t.text === 'DB_PORT')).toBe(true);
    expect(tokens.some((t) => t.token === 'operator' && t.text === '=')).toBe(true);
    expect(tokens.some((t) => t.token === 'number' && t.text === '5432')).toBe(true);
    expect(tokens.some((t) => t.token === 'bool' && t.text === 'true')).toBe(true);
    expect(tokens.some((t) => t.token === 'string' && t.text === '"sk_${ENV}"')).toBe(true);
  });

  it('tokenizes INI sections, keys, comments, variables, booleans, numbers and continued values', () => {
    const tokens = tokenizeLines(
      iniStreamParser,
      '# top\n; also\n[Service]\nType=simple\nRestart=on-failure\nRestartSec=5s\nNoNewPrivileges=yes\nExecStart=/usr/bin/app "--name=x" $FOO %n \\\n  --more\n[Install]',
    );
    const find = (text: string) => tokens.find((t) => t.text === text)?.token;
    expect(find('# top')).toBe('comment');
    expect(find('; also')).toBe('comment');
    expect(find('[Service]')).toBe('header');
    expect(find('[Install]')).toBe('header');
    expect(find('Type')).toBe('property');
    expect(find('=')).toBe('operator');
    expect(find('5s')).toBe('number');
    expect(find('yes')).toBe('bool');
    expect(find('"--name=x"')).toBe('string');
    expect(find('$FOO')).toBe('def');
    expect(find('%n')).toBe('atom');
    // The continuation line stays a value, not a (invalid) key.
    expect(find('--more')).toBe('string');
  });

  it('tokenizes TOML headers, keys, strings, numbers, booleans, and comments', () => {
    const tokens = tokenizeLines(
      tomlStreamParser,
      '[database]\nhost = "localhost"\nport = 5432\nenabled = true # active',
    );
    expect(tokens.some((t) => t.token === 'header' && t.text === '[database]')).toBe(true);
    expect(tokens.some((t) => t.token === 'property' && t.text === 'host')).toBe(true);
    expect(tokens.some((t) => t.token === 'string' && t.text === '"localhost"')).toBe(true);
    expect(tokens.some((t) => t.token === 'number' && t.text === '5432')).toBe(true);
    expect(tokens.some((t) => t.token === 'bool' && t.text === 'true')).toBe(true);
    expect(tokens.some((t) => t.token === 'comment' && t.text === '# active')).toBe(true);
  });

  it('tokenizes CSV headers, delimiters, quoted fields, numbers, and booleans', () => {
    const tokens = tokenizeLines(csvStreamParser, 'id,name,active\n42,"Lovelace, Ada",true');
    expect(tokens.filter((t) => t.token === 'property').map((t) => t.text)).toEqual([
      'id',
      'name',
      'active',
    ]);
    expect(tokens.some((t) => t.token === 'number' && t.text === '42')).toBe(true);
    expect(tokens.some((t) => t.token === 'string' && t.text === '"Lovelace, Ada"')).toBe(true);
    expect(tokens.some((t) => t.token === 'bool' && t.text === 'true')).toBe(true);
  });

  it('tokenizes Java keywords, annotations, types, strings, numbers, comments and text blocks', () => {
    const tokens = tokenizeLines(
      javaStreamParser,
      [
        '@Entity',
        'public class User { // note',
        '  private Long id = 42L;',
        '  String s = "a\\"b";',
        '  String t = """',
        '  multi',
        '  """;',
        '  /* block',
        '  end */ boolean ok = true;',
        '}',
      ].join('\n'),
    );
    const find = (text: string) => tokens.find((t) => t.text === text)?.token;
    expect(find('@Entity')).toBe('meta');
    expect(find('public')).toBe('keyword');
    expect(find('User')).toBe('typeName');
    expect(find('42L')).toBe('number');
    expect(find('"a\\"b"')).toBe('string');
    expect(find('// note')).toBe('comment');
    expect(tokens.filter((t) => t.token === 'string').map((t) => t.text)).toContain('  multi');
    expect(find('  end */')).toBe('comment');
    expect(find('true')).toBe('atom');
  });

  it('tokenizes C# verbatim strings, preprocessor lines and keywords', () => {
    const tokens = tokenizeLines(
      csharpStreamParser,
      ['#nullable enable', 'public string Path { get; set; } = @"C:\\x ""q""";', 'var n = 3.5m;'].join('\n'),
    );
    const find = (text: string) => tokens.find((t) => t.text === text)?.token;
    expect(find('#nullable enable')).toBe('meta');
    expect(find('string')).toBe('keyword');
    expect(find('get')).toBe('keyword');
    expect(find('@"C:\\x ""q"""')).toBe('string');
    expect(find('3.5m')).toBe('number');
  });

  it('tokenizes Prisma blocks, fields, scalar types and attributes', () => {
    const tokens = tokenizeLines(
      prismaStreamParser,
      ['model User {', '  id    Int     @id @default(autoincrement())', '  email String? @unique // c', '  posts Post[]', '}'].join('\n'),
    );
    const find = (text: string) => tokens.find((t) => t.text === text)?.token;
    expect(find('model')).toBe('keyword');
    expect(find('id')).toBe('propertyName');
    expect(find('Int')).toBe('typeName');
    expect(find('@id')).toBe('meta');
    expect(find('@default')).toBe('meta');
    expect(find('Post')).toBe('typeName');
    expect(find('// c')).toBe('comment');
  });
});

describe('loadLanguageExtension', () => {
  it('dynamically resolves extensions for supported languages and SQL dialects', async () => {
    expect(await loadLanguageExtension('plain')).toEqual([]);
    expect(await loadLanguageExtension('json')).toBeDefined();
    expect(await loadLanguageExtension('sql', 'mysql')).toBeDefined();
    expect(await loadLanguageExtension('env')).toBeDefined();
    expect(await loadLanguageExtension('toml')).toBeDefined();
    expect(await loadLanguageExtension('csv')).toBeDefined();
    expect(await loadLanguageExtension('java')).toBeDefined();
    expect(await loadLanguageExtension('csharp')).toBeDefined();
    expect(await loadLanguageExtension('prisma')).toBeDefined();
    expect(await loadLanguageExtension('ini')).toBeDefined();
  });
});

describe('CodeEditor component', () => {
  it('renders toolbar badge, stats, error banner, errorLine highlight, and clears editable content', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState('{\n  "bad": \n}');
      return (
        <CodeEditor
          label="JSON input"
          language="json"
          value={value}
          onChange={setValue}
          error="Line 2: Unexpected token"
          errorLine={2}
        />
      );
    }
    const { container } = render(<Harness />);

    expect(screen.getByText('JSON')).toBeInTheDocument();
    expect(screen.getByText(/3 lines/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Line 2: Unexpected token');

    // Wait for lazy CodeEditorInner to mount and apply `.cm-error-line` on line 2.
    await waitFor(() => {
      expect(container.querySelector('.cm-editor')).toBeInTheDocument();
      expect(container.querySelector('.cm-error-line')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /clear/i }));
    await waitFor(() => {
      expect(screen.getByText(/0 chars · 0 lines · 0 B/)).toBeInTheDocument();
    });
  });

  it('renders read-only mode with Copy button and no Clear button', async () => {
    render(<CodeEditor label="SQL output" language="sql" value="SELECT 1;" />);
    await waitFor(() => {
      expect(screen.getByLabelText('SQL output')).toHaveAttribute('aria-readonly', 'true');
    });
    expect(screen.getByText('SQL')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /clear/i })).not.toBeInTheDocument();
  });
});
