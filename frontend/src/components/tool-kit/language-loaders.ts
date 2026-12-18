import type { Extension } from '@codemirror/state';
import type { CodeLanguage, SqlEditorDialect } from './code-languages';

/**
 * Dynamically imports ONLY the requested language grammar so each tool downloads
 * only the parser(s) it actually renders. Never import language packages eagerly.
 */
export async function loadLanguageExtension(
  language: CodeLanguage,
  sqlDialect: SqlEditorDialect = 'postgresql',
): Promise<Extension> {
  switch (language) {
    case 'plain':
      return [];
    case 'json': {
      const { json } = await import('@codemirror/lang-json');
      return json();
    }
    case 'sql': {
      const { sql, PostgreSQL, MySQL, SQLite, StandardSQL } = await import('@codemirror/lang-sql');
      const dialectMap = {
        postgresql: PostgreSQL,
        mysql: MySQL,
        sqlite: SQLite,
        sql: StandardSQL,
      } as const;
      return sql({ dialect: dialectMap[sqlDialect] });
    }
    case 'xml': {
      const { xml } = await import('@codemirror/lang-xml');
      return xml();
    }
    case 'html': {
      const { html } = await import('@codemirror/lang-html');
      return html();
    }
    case 'yaml': {
      const { yaml } = await import('@codemirror/lang-yaml');
      return yaml();
    }
    case 'toml': {
      const { tomlLanguage } = await import('./languages/toml');
      return tomlLanguage;
    }
    case 'csv': {
      const { csvLanguage } = await import('./languages/csv');
      return csvLanguage;
    }
    case 'typescript': {
      const { javascript } = await import('@codemirror/lang-javascript');
      return javascript({ typescript: true });
    }
    case 'javascript': {
      const { javascript } = await import('@codemirror/lang-javascript');
      return javascript({ typescript: false });
    }
    case 'markdown': {
      const { markdown } = await import('@codemirror/lang-markdown');
      return markdown();
    }
    case 'env': {
      const { envLanguage } = await import('./languages/env');
      return envLanguage;
    }
    case 'css': {
      const { css } = await import('@codemirror/lang-css');
      return css();
    }
    case 'java': {
      const { javaLanguage } = await import('./languages/clike');
      return javaLanguage;
    }
    case 'csharp': {
      const { csharpLanguage } = await import('./languages/clike');
      return csharpLanguage;
    }
    case 'prisma': {
      const { prismaLanguage } = await import('./languages/prisma');
      return prismaLanguage;
    }
    case 'ini': {
      const { iniLanguage } = await import('./languages/ini');
      return iniLanguage;
    }
  }
}
