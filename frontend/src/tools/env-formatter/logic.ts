export type EnvOutputMode = 'format' | 'example';
export type DeduplicateStrategy = 'keep-all' | 'keep-last' | 'keep-first';
export type ExampleValueStyle = 'empty' | 'placeholder';

export interface EnvFormatOptions {
  mode: EnvOutputMode;
  sortKeys: boolean;
  deduplicate: DeduplicateStrategy;
  stripComments: boolean;
  exampleStyle: ExampleValueStyle;
}

export interface EnvSyntaxError {
  line: number;
  message: string;
}

export interface EnvDuplicate {
  key: string;
  line: number;
  firstLine: number;
}

export interface EnvProcessResult {
  output: string;
  errors: EnvSyntaxError[];
  duplicates: EnvDuplicate[];
  keyCount: number;
  uniqueKeyCount: number;
}

export const DEFAULT_ENV_OPTIONS: EnvFormatOptions = {
  mode: 'format',
  sortKeys: false,
  deduplicate: 'keep-all',
  stripComments: false,
  exampleStyle: 'empty',
};

export const SAMPLE_ENV = `# Server configuration
NODE_ENV=development
PORT=8080

# Database credentials
DATABASE_URL="postgresql://app_user:s3cr3t_p4ss@localhost:5432/utilix_db"
REDIS_URL=redis://localhost:6379/0

# Third-party API keys
export STRIPE_SECRET_KEY='sk_test_51N9xExampleSecretValue'
JWT_SECRET="super-secret-signing-key" # rotate every 90 days

# Duplicate key example
PORT=3000
`;

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface ParsedEntry {
  kind: 'entry';
  key: string;
  rawValue: string;
  inlineComment: string | null;
  leadingComments: string[];
  line: number;
}

interface ParsedTrailingComments {
  kind: 'trailing';
  comments: string[];
}

type QuoteChar = '"' | "'" | '`';

function parseValueAndComment(
  rawRight: string,
  key: string,
  line: number,
): { rawValue: string; inlineComment: string | null; error: EnvSyntaxError | null } {
  const trimmedStart = rawRight.trimStart();
  if (trimmedStart === '') {
    return { rawValue: '', inlineComment: null, error: null };
  }
  if (trimmedStart.startsWith('#')) {
    return { rawValue: '', inlineComment: trimmedStart, error: null };
  }

  const firstChar = trimmedStart[0] as string;
  if (firstChar === '"' || firstChar === "'" || firstChar === '`') {
    const quote = firstChar as QuoteChar;
    let i = 1;
    while (i < trimmedStart.length) {
      const ch = trimmedStart[i];
      if (ch === '\\' && quote !== "'") {
        i += 2;
        continue;
      }
      if (ch === quote) {
        const quotedValue = trimmedStart.slice(0, i + 1);
        const rest = trimmedStart.slice(i + 1).trim();
        if (rest === '') {
          return { rawValue: quotedValue, inlineComment: null, error: null };
        }
        if (rest.startsWith('#')) {
          return { rawValue: quotedValue, inlineComment: rest, error: null };
        }
        return {
          rawValue: quotedValue,
          inlineComment: null,
          error: {
            line,
            message: `Line ${line}: Unexpected characters after closing quote for '${key}'.`,
          },
        };
      }
      i += 1;
    }
    const quoteName = quote === '"' ? 'double' : quote === "'" ? 'single' : 'backtick';
    return {
      rawValue: trimmedStart,
      inlineComment: null,
      error: {
        line,
        message: `Line ${line}: Unterminated ${quoteName}-quoted value for '${key}'.`,
      },
    };
  }

  // Unquoted value: an inline `#` preceded by whitespace starts a comment.
  const commentMatch = /\s+(#.*)$/.exec(trimmedStart);
  if (commentMatch && commentMatch.index !== undefined) {
    const valuePart = trimmedStart.slice(0, commentMatch.index).trimEnd();
    return { rawValue: valuePart, inlineComment: commentMatch[1] ?? null, error: null };
  }

  return { rawValue: trimmedStart.trimEnd(), inlineComment: null, error: null };
}

function buildExampleValue(key: string, style: ExampleValueStyle): string {
  if (style === 'empty') return '';
  return `<${key.toLowerCase()}>`;
}

function formatEntryLine(entry: ParsedEntry, options: EnvFormatOptions): string {
  const value =
    options.mode === 'example'
      ? buildExampleValue(entry.key, options.exampleStyle)
      : entry.rawValue;
  const commentSuffix =
    !options.stripComments && entry.inlineComment ? ` ${entry.inlineComment}` : '';
  return `${entry.key}=${value}${commentSuffix}`;
}

/**
 * Parses, validates, formats, and optionally sanitizes a `.env` document.
 * Never throws on malformed user input.
 */
export function processEnv(
  input: string,
  options: EnvFormatOptions = DEFAULT_ENV_OPTIONS,
): EnvProcessResult {
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (source.trim() === '') {
    return { output: '', errors: [], duplicates: [], keyCount: 0, uniqueKeyCount: 0 };
  }

  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const errors: EnvSyntaxError[] = [];
  const duplicates: EnvDuplicate[] = [];
  const firstSeenLine = new Map<string, number>();
  const entries: ParsedEntry[] = [];
  let pendingComments: string[] = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const rawLine = lines[idx] ?? '';
    const trimmed = rawLine.trim();

    if (trimmed === '') {
      if (pendingComments.length > 0 && pendingComments[pendingComments.length - 1] !== '') {
        pendingComments.push('');
      } else if (entries.length > 0 && pendingComments.length === 0) {
        pendingComments.push('');
      }
      continue;
    }

    if (trimmed.startsWith('#')) {
      pendingComments.push(trimmed);
      continue;
    }

    // Strip optional leading `export ` keyword.
    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice('export '.length).trimStart()
      : trimmed;

    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex === -1) {
      errors.push({
        line: lineNumber,
        message: `Line ${lineNumber}: Missing '=' in assignment '${trimmed}'.`,
      });
      continue;
    }

    const key = withoutExport.slice(0, eqIndex).trim();
    const rawRight = withoutExport.slice(eqIndex + 1);

    if (key === '') {
      errors.push({
        line: lineNumber,
        message: `Line ${lineNumber}: Missing variable name before '='.`,
      });
      continue;
    }

    if (!KEY_PATTERN.test(key)) {
      errors.push({
        line: lineNumber,
        message: `Line ${lineNumber}: Invalid variable name '${key}' (use letters, digits, and underscores, starting with a letter or '_').`,
      });
      continue;
    }

    const parsedValue = parseValueAndComment(rawRight, key, lineNumber);
    if (parsedValue.error) {
      errors.push(parsedValue.error);
      continue;
    }

    const previousLine = firstSeenLine.get(key);
    if (previousLine !== undefined) {
      duplicates.push({ key, line: lineNumber, firstLine: previousLine });
    } else {
      firstSeenLine.set(key, lineNumber);
    }

    entries.push({
      kind: 'entry',
      key,
      rawValue: parsedValue.rawValue,
      inlineComment: parsedValue.inlineComment,
      leadingComments: pendingComments,
      line: lineNumber,
    });
    pendingComments = [];
  }

  const trailing: ParsedTrailingComments | null =
    pendingComments.some((c) => c !== '')
      ? { kind: 'trailing', comments: pendingComments }
      : null;

  const keyCount = entries.length;
  const uniqueKeyCount = firstSeenLine.size;

  if (errors.length > 0) {
    return { output: '', errors, duplicates, keyCount, uniqueKeyCount };
  }

  // Apply deduplication strategy.
  let filteredEntries = entries;
  if (options.deduplicate === 'keep-first') {
    const seen = new Set<string>();
    filteredEntries = entries.filter((entry) => {
      if (seen.has(entry.key)) return false;
      seen.add(entry.key);
      return true;
    });
  } else if (options.deduplicate === 'keep-last') {
    const lastIndexByKey = new Map<string, number>();
    entries.forEach((entry, idx) => {
      lastIndexByKey.set(entry.key, idx);
    });
    filteredEntries = entries.filter((entry, idx) => lastIndexByKey.get(entry.key) === idx);
  }

  // Sort keys alphabetically if requested (preserving stable order for identical keys).
  const orderedEntries = options.sortKeys
    ? [...filteredEntries].sort((a, b) => a.key.localeCompare(b.key) || a.line - b.line)
    : filteredEntries;

  const outputLines: string[] = [];

  orderedEntries.forEach((entry, index) => {
    if (!options.stripComments && entry.leadingComments.length > 0) {
      if (options.sortKeys) {
        // When sorting, keep comments immediately attached to this variable, dropping stray blank separators.
        const commentsOnly = entry.leadingComments.filter((line) => line !== '');
        if (commentsOnly.length > 0) {
          if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
            outputLines.push('');
          }
          outputLines.push(...commentsOnly);
        }
      } else {
        for (const commentLine of entry.leadingComments) {
          if (commentLine === '') {
            if (index > 0 && outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
              outputLines.push('');
            }
          } else {
            outputLines.push(commentLine);
          }
        }
      }
    }
    outputLines.push(formatEntryLine(entry, options));
  });

  if (!options.stripComments && !options.sortKeys && trailing) {
    for (const commentLine of trailing.comments) {
      if (commentLine === '') {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
          outputLines.push('');
        }
      } else {
        outputLines.push(commentLine);
      }
    }
  }

  // Trim trailing blank lines cleanly.
  while (outputLines.length > 0 && outputLines[outputLines.length - 1] === '') {
    outputLines.pop();
  }

  return {
    output: outputLines.join('\n'),
    errors,
    duplicates,
    keyCount,
    uniqueKeyCount,
  };
}
