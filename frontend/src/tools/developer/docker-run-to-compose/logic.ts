export type ComposeIndent = '2' | '4';
export type ComposeEnvStyle = 'map' | 'list';

export interface DockerComposeOptions {
  indent: ComposeIndent;
  envStyle: ComposeEnvStyle;
  includeLegacyVersion: boolean;
}

export interface DockerComposeResult {
  output: string;
  error: string | null;
  warnings: string[];
  serviceName: string | null;
}

export const DEFAULT_COMPOSE_OPTIONS: DockerComposeOptions = {
  indent: '2',
  envStyle: 'map',
  includeLegacyVersion: false,
};

export const SAMPLE_DOCKER_RUN = `docker run -d \\
  --name postgres-db \\
  --restart unless-stopped \\
  --network backend-net \\
  -p 127.0.0.1:5432:5432 \\
  -v pgdata:/var/lib/postgresql/data \\
  -v ./init.sql:/docker-entrypoint-initdb.d/init.sql:ro \\
  -e POSTGRES_USER=tools_user \\
  -e POSTGRES_PASSWORD="change_me_secret" \\
  -e POSTGRES_DB=tools_db \\
  postgres:16-alpine postgres -c max_connections=200`;

interface TokenizeResult {
  tokens: string[];
  error: string | null;
}

/**
 * Tokenizes a POSIX shell command string, supporting single quotes, double quotes,
 * backslash escapes, `#` comment lines, and `\` newline continuations.
 */
export function tokenizeDockerCommand(input: string): TokenizeResult {
  // Normalize CRLF -> LF first so `\` line continuations work identically across OSes.
  const normalized = input.replace(/\r\n?/g, '\n');

  // Strip full-line comments before tokenizing.
  const filteredLines = normalized
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');

  const tokens: string[] = [];
  let current = '';
  let inToken = false;
  let quote: "'" | '"' | null = null;
  let i = 0;

  while (i < filteredLines.length) {
    const ch = filteredLines[i] as string;

    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      i += 1;
      continue;
    }

    if (quote === '"') {
      if (ch === '"') {
        quote = null;
        i += 1;
        continue;
      }
      if (ch === '\\') {
        if (i + 1 >= filteredLines.length) {
          return { tokens: [], error: 'Trailing backslash inside double-quoted argument.' };
        }
        const next = filteredLines[i + 1] as string;
        if (next === '\n') {
          i += 2;
          continue;
        }
        if (next === '"' || next === '\\' || next === '$' || next === '`') {
          current += next;
          i += 2;
          continue;
        }
      }
      current += ch;
      i += 1;
      continue;
    }

    // Unquoted context
    if (ch === '\\') {
      if (i + 1 >= filteredLines.length) {
        return { tokens: [], error: 'Trailing backslash at end of command.' };
      }
      const next = filteredLines[i + 1] as string;
      if (next === '\n') {
        // Line continuation: skip backslash + newline.
        i += 2;
        continue;
      }
      current += next;
      inToken = true;
      i += 2;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      inToken = true;
      i += 1;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\n') {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      i += 1;
      continue;
    }

    current += ch;
    inToken = true;
    i += 1;
  }

  if (quote !== null) {
    return {
      tokens: [],
      error: `Unterminated ${quote === '"' ? 'double' : 'single'} quote in command.`,
    };
  }

  if (inToken) {
    tokens.push(current);
  }

  return { tokens, error: null };
}

const VALUE_SHORT_FLAGS: Record<string, string> = {
  p: '--publish',
  v: '--volume',
  e: '--env',
  l: '--label',
  u: '--user',
  w: '--workdir',
  h: '--hostname',
  m: '--memory',
};

const BOOLEAN_SHORT_FLAGS = new Set(['d', 'i', 't', 'P']);

const BOOLEAN_LONG_FLAGS = new Set([
  '--detach',
  '--interactive',
  '--tty',
  '--rm',
  '--privileged',
  '--read-only',
  '--init',
  '--publish-all',
]);

const SPECIAL_NETWORK_MODES = new Set(['bridge', 'host', 'none']);

function sanitizeServiceName(raw: string): string {
  // Strip registry/org path and tag/digest from image or container name.
  const withoutDigest = raw.split('@')[0] ?? raw;
  const lastSlash = withoutDigest.lastIndexOf('/');
  const basePart = lastSlash >= 0 ? withoutDigest.slice(lastSlash + 1) : withoutDigest;
  const withoutTag = basePart.split(':')[0] ?? basePart;
  const cleaned = withoutTag
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'app';
}

function isNamedVolumeSource(source: string): boolean {
  if (source === '') return false;
  if (
    source.startsWith('/') ||
    source.startsWith('./') ||
    source.startsWith('../') ||
    source.startsWith('~') ||
    source.startsWith('$') ||
    source === '.' ||
    source === '..'
  ) {
    return false;
  }
  // Windows drive path like C:\ or C:/
  if (/^[A-Za-z]:[\\/]/.test(source)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(source);
}

function extractNamedVolume(volumeSpec: string): string | null {
  // Windows host paths start with `C:\...` so the first colon is after the drive letter.
  if (/^[A-Za-z]:[\\/]/.test(volumeSpec)) return null;
  const colonIdx = volumeSpec.indexOf(':');
  if (colonIdx <= 0) return null;
  const source = volumeSpec.slice(0, colonIdx);
  return isNamedVolumeSource(source) ? source : null;
}

function parseMountFlag(mountSpec: string): {
  volumeEntry?: string;
  namedVolume?: string;
  tmpfsEntry?: string;
} {
  const parts = mountSpec.split(',');
  const kv = new Map<string, string>();
  let readonly = false;
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) {
      if (part === 'readonly' || part === 'ro') readonly = true;
    } else {
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      if ((k === 'readonly' || k === 'ro') && (v === 'true' || v === '1')) {
        readonly = true;
      } else {
        kv.set(k, v);
      }
    }
  }
  const type = kv.get('type') ?? 'volume';
  const source = kv.get('source') ?? kv.get('src') ?? '';
  const target = kv.get('target') ?? kv.get('dst') ?? kv.get('destination') ?? '';

  if (type === 'tmpfs' && target) {
    return { tmpfsEntry: target };
  }
  if (target) {
    const base = source ? `${source}:${target}` : target;
    const volumeEntry = readonly ? `${base}:ro` : base;
    const namedVolume = type === 'volume' && isNamedVolumeSource(source) ? source : undefined;
    return { volumeEntry, namedVolume };
  }
  return {};
}

const YAML_SPECIAL_VALUES = new Set([
  'true',
  'false',
  'null',
  '~',
  'yes',
  'no',
  'on',
  'off',
]);

function formatYamlScalar(value: string): string {
  if (value === '') return '""';
  if (YAML_SPECIAL_VALUES.has(value.toLowerCase())) {
    return JSON.stringify(value);
  }
  // Numeric-looking strings or port mappings like 80:80 (YAML 1.1 sexagesimal hazard) get quoted.
  if (/^-?\d+(\.\d+)?$/.test(value) || /^\d+(:\d+)+$/.test(value)) {
    return JSON.stringify(value);
  }
  // Quote if YAML syntax indicators or comments could misparse the scalar.
  if (
    /[{}[\],&*?|<>=!%@`'"\\#]/.test(value) && !/^[A-Za-z_][A-Za-z0-9_]*=[A-Za-z0-9_./:-]*$/.test(value)
  ) {
    return JSON.stringify(value);
  }
  if (
    value.includes(': ') ||
    value.endsWith(':') ||
    value.startsWith(':') ||
    value.includes('\n') ||
    value.startsWith('-') ||
    value.startsWith(' ') ||
    value.endsWith(' ')
  ) {
    return JSON.stringify(value);
  }
  return value;
}

function formatYamlKey(key: string): string {
  return /^[A-Za-z0-9_.-]+$/.test(key) ? key : JSON.stringify(key);
}

interface ParsedRunSpec {
  image: string;
  containerName?: string;
  hostname?: string;
  user?: string;
  workingDir?: string;
  restart?: string;
  entrypoint?: string;
  network?: string;
  shmSize?: string;
  cpus?: string;
  memory?: string;
  stdinOpen: boolean;
  tty: boolean;
  privileged: boolean;
  readOnly: boolean;
  init: boolean;
  ports: string[];
  expose: string[];
  volumes: string[];
  namedVolumes: string[];
  tmpfs: string[];
  envList: string[];
  envFiles: string[];
  labels: string[];
  extraHosts: string[];
  dns: string[];
  capAdd: string[];
  capDrop: string[];
  command: string[];
  warnings: string[];
}

/**
 * Converts a `docker run` CLI command into a formatted `docker-compose.yml` document.
 * Pure TypeScript, never throws.
 */
export function convertDockerRunToCompose(
  input: string,
  options: DockerComposeOptions = DEFAULT_COMPOSE_OPTIONS,
): DockerComposeResult {
  if (input.trim() === '') {
    return { output: '', error: null, warnings: [], serviceName: null };
  }

  const tokenized = tokenizeDockerCommand(input);
  if (tokenized.error) {
    return { output: '', error: tokenized.error, warnings: [], serviceName: null };
  }

  const tokens = [...tokenized.tokens];
  if (tokens.length === 0) {
    return { output: '', error: null, warnings: [], serviceName: null };
  }

  // Strip optional prompt symbol (`$`) or `sudo`.
  if (tokens[0] === '$') tokens.shift();
  if (tokens[0] === 'sudo') tokens.shift();

  let cursor = 0;
  const bin = tokens[cursor];
  if (bin !== 'docker' && bin !== 'podman') {
    return {
      output: '',
      error: `Expected a 'docker run' command, found '${bin ?? ''}'.`,
      warnings: [],
      serviceName: null,
    };
  }
  cursor += 1;

  if (tokens[cursor] === 'container' && tokens[cursor + 1] === 'run') {
    cursor += 2;
  } else if (tokens[cursor] === 'run') {
    cursor += 1;
  } else {
    return {
      output: '',
      error: `Expected 'docker run' (or 'docker container run'), found '${bin} ${tokens[cursor] ?? ''}'.`,
      warnings: [],
      serviceName: null,
    };
  }

  const spec: ParsedRunSpec = {
    image: '',
    stdinOpen: false,
    tty: false,
    privileged: false,
    readOnly: false,
    init: false,
    ports: [],
    expose: [],
    volumes: [],
    namedVolumes: [],
    tmpfs: [],
    envList: [],
    envFiles: [],
    labels: [],
    extraHosts: [],
    dns: [],
    capAdd: [],
    capDrop: [],
    command: [],
    warnings: [],
  };

  const namedVolumeSet = new Set<string>();

  function applyValueFlag(flag: string, value: string) {
    switch (flag) {
      case '--name':
        spec.containerName = value;
        break;
      case '--publish':
        spec.ports.push(value);
        break;
      case '--expose':
        spec.expose.push(value);
        break;
      case '--volume': {
        spec.volumes.push(value);
        const named = extractNamedVolume(value);
        if (named && !namedVolumeSet.has(named)) {
          namedVolumeSet.add(named);
          spec.namedVolumes.push(named);
        }
        break;
      }
      case '--mount': {
        const parsedMount = parseMountFlag(value);
        if (parsedMount.volumeEntry) spec.volumes.push(parsedMount.volumeEntry);
        if (parsedMount.namedVolume && !namedVolumeSet.has(parsedMount.namedVolume)) {
          namedVolumeSet.add(parsedMount.namedVolume);
          spec.namedVolumes.push(parsedMount.namedVolume);
        }
        if (parsedMount.tmpfsEntry) spec.tmpfs.push(parsedMount.tmpfsEntry);
        break;
      }
      case '--tmpfs':
        spec.tmpfs.push(value);
        break;
      case '--env':
        spec.envList.push(value);
        break;
      case '--env-file':
        spec.envFiles.push(value);
        break;
      case '--restart':
        spec.restart = value;
        break;
      case '--network':
      case '--net':
        spec.network = value;
        break;
      case '--hostname':
        spec.hostname = value;
        break;
      case '--user':
        spec.user = value;
        break;
      case '--workdir':
        spec.workingDir = value;
        break;
      case '--entrypoint':
        spec.entrypoint = value;
        break;
      case '--label':
        spec.labels.push(value);
        break;
      case '--add-host':
        spec.extraHosts.push(value);
        break;
      case '--dns':
        spec.dns.push(value);
        break;
      case '--cap-add':
        spec.capAdd.push(value);
        break;
      case '--cap-drop':
        spec.capDrop.push(value);
        break;
      case '--shm-size':
        spec.shmSize = value;
        break;
      case '--cpus':
        spec.cpus = value;
        break;
      case '--memory':
        spec.memory = value;
        break;
      default:
        spec.warnings.push(`Ignored unsupported flag '${flag}'.`);
        break;
    }
  }

  function applyBooleanFlag(flag: string) {
    switch (flag) {
      case '-d':
      case '--detach':
        // Compose services run detached via `docker compose up -d`.
        break;
      case '-i':
      case '--interactive':
        spec.stdinOpen = true;
        break;
      case '-t':
      case '--tty':
        spec.tty = true;
        break;
      case '--privileged':
        spec.privileged = true;
        break;
      case '--read-only':
        spec.readOnly = true;
        break;
      case '--init':
        spec.init = true;
        break;
      case '--rm':
        spec.warnings.push(
          "Note: '--rm' is omitted because Compose manages container lifecycle (use 'docker compose run --rm' for one-off tasks).",
        );
        break;
      case '-P':
      case '--publish-all':
        spec.warnings.push(
          "Note: '-P / --publish-all' has no direct Compose equivalent; list explicit port mappings with '-p'.",
        );
        break;
      default:
        spec.warnings.push(`Ignored flag '${flag}'.`);
        break;
    }
  }

  while (cursor < tokens.length) {
    const token = tokens[cursor] as string;

    if (token === '--') {
      cursor += 1;
      break;
    }

    if (!token.startsWith('-') || token === '-') {
      // Reached the image positional argument.
      break;
    }

    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const flag = token.slice(0, eqIdx);
        const val = token.slice(eqIdx + 1);
        if (BOOLEAN_LONG_FLAGS.has(flag)) {
          if (val !== 'false' && val !== '0') applyBooleanFlag(flag);
        } else {
          applyValueFlag(flag, val);
        }
        cursor += 1;
        continue;
      }

      if (BOOLEAN_LONG_FLAGS.has(token)) {
        applyBooleanFlag(token);
        cursor += 1;
        continue;
      }

      if (cursor + 1 >= tokens.length) {
        return {
          output: '',
          error: `Flag '${token}' requires a value.`,
          warnings: spec.warnings,
          serviceName: null,
        };
      }
      applyValueFlag(token, tokens[cursor + 1] as string);
      cursor += 2;
      continue;
    }

    // Short flags (`-p 80:80`, `-p80:80`, `-dit`, `-itp 80:80`)
    const chars = token.slice(1);
    let charIdx = 0;
    let consumedNext = false;
    while (charIdx < chars.length) {
      const ch = chars[charIdx] as string;
      const mappedLong = VALUE_SHORT_FLAGS[ch];
      if (mappedLong) {
        const attachedValue = chars.slice(charIdx + 1);
        if (attachedValue !== '') {
          applyValueFlag(mappedLong, attachedValue);
        } else {
          if (cursor + 1 >= tokens.length) {
            return {
              output: '',
              error: `Flag '-${ch}' requires a value.`,
              warnings: spec.warnings,
              serviceName: null,
            };
          }
          applyValueFlag(mappedLong, tokens[cursor + 1] as string);
          consumedNext = true;
        }
        break;
      }
      if (BOOLEAN_SHORT_FLAGS.has(ch)) {
        applyBooleanFlag(`-${ch}`);
        charIdx += 1;
      } else {
        spec.warnings.push(`Ignored unknown short flag '-${ch}'.`);
        charIdx += 1;
      }
    }
    cursor += consumedNext ? 2 : 1;
  }

  if (cursor >= tokens.length) {
    return {
      output: '',
      error: "Missing container image name in 'docker run' command.",
      warnings: spec.warnings,
      serviceName: null,
    };
  }

  spec.image = tokens[cursor] as string;
  spec.command = tokens.slice(cursor + 1);

  const serviceName = sanitizeServiceName(spec.containerName ?? spec.image);
  const step = options.indent === '4' ? '    ' : '  ';
  const s1 = step;
  const s2 = step.repeat(2);
  const s3 = step.repeat(3);
  const s4 = step.repeat(4);

  const lines: string[] = [];
  if (options.includeLegacyVersion) {
    lines.push('version: "3.8"');
    lines.push('');
  }

  lines.push('services:');
  lines.push(`${s1}${formatYamlKey(serviceName)}:`);
  lines.push(`${s2}image: ${formatYamlScalar(spec.image)}`);

  if (spec.containerName) {
    lines.push(`${s2}container_name: ${formatYamlScalar(spec.containerName)}`);
  }
  if (spec.hostname) {
    lines.push(`${s2}hostname: ${formatYamlScalar(spec.hostname)}`);
  }
  if (spec.restart) {
    lines.push(`${s2}restart: ${formatYamlScalar(spec.restart)}`);
  }
  if (spec.user) {
    lines.push(`${s2}user: ${formatYamlScalar(spec.user)}`);
  }
  if (spec.workingDir) {
    lines.push(`${s2}working_dir: ${formatYamlScalar(spec.workingDir)}`);
  }
  if (spec.entrypoint !== undefined) {
    lines.push(`${s2}entrypoint: ${formatYamlScalar(spec.entrypoint)}`);
  }
  if (spec.stdinOpen) lines.push(`${s2}stdin_open: true`);
  if (spec.tty) lines.push(`${s2}tty: true`);
  if (spec.privileged) lines.push(`${s2}privileged: true`);
  if (spec.readOnly) lines.push(`${s2}read_only: true`);
  if (spec.init) lines.push(`${s2}init: true`);
  if (spec.shmSize) {
    lines.push(`${s2}shm_size: ${formatYamlScalar(spec.shmSize)}`);
  }

  let customNetwork: string | null = null;
  if (spec.network) {
    if (SPECIAL_NETWORK_MODES.has(spec.network) || spec.network.startsWith('container:')) {
      lines.push(`${s2}network_mode: ${formatYamlScalar(spec.network)}`);
    } else {
      customNetwork = spec.network;
    }
  }

  const pushStringList = (key: string, items: string[], alwaysQuote = false) => {
    if (items.length === 0) return;
    lines.push(`${s2}${key}:`);
    for (const item of items) {
      lines.push(`${s3}- ${alwaysQuote ? JSON.stringify(item) : formatYamlScalar(item)}`);
    }
  };

  pushStringList('ports', spec.ports, true);
  pushStringList('expose', spec.expose, true);
  pushStringList('volumes', spec.volumes);
  pushStringList('tmpfs', spec.tmpfs);
  pushStringList('env_file', spec.envFiles);

  if (spec.envList.length > 0) {
    lines.push(`${s2}environment:`);
    // If any entry passes a host var without `=` (e.g. `-e SECRET_KEY`), list format preserves null passthrough cleanly,
    // or map format writes `SECRET_KEY: null`.
    if (options.envStyle === 'list') {
      for (const item of spec.envList) {
        lines.push(`${s3}- ${formatYamlScalar(item)}`);
      }
    } else {
      // Deduplicate keeping last when emitting a YAML mapping.
      const envMap = new Map<string, string | null>();
      for (const item of spec.envList) {
        const eq = item.indexOf('=');
        if (eq === -1) {
          envMap.set(item, null);
        } else {
          envMap.set(item.slice(0, eq), item.slice(eq + 1));
        }
      }
      for (const [k, v] of envMap.entries()) {
        if (v === null) {
          lines.push(`${s3}${formatYamlKey(k)}: null`);
        } else {
          lines.push(`${s3}${formatYamlKey(k)}: ${formatYamlScalar(v)}`);
        }
      }
    }
  }

  if (spec.labels.length > 0) {
    lines.push(`${s2}labels:`);
    for (const label of spec.labels) {
      lines.push(`${s3}- ${formatYamlScalar(label)}`);
    }
  }

  pushStringList('extra_hosts', spec.extraHosts, true);
  pushStringList('dns', spec.dns);
  pushStringList('cap_add', spec.capAdd);
  pushStringList('cap_drop', spec.capDrop);

  if (customNetwork) {
    lines.push(`${s2}networks:`);
    lines.push(`${s3}- ${formatYamlScalar(customNetwork)}`);
  }

  if (spec.cpus || spec.memory) {
    lines.push(`${s2}deploy:`);
    lines.push(`${s3}resources:`);
    lines.push(`${s4}limits:`);
    const s5 = step.repeat(5);
    if (spec.cpus) lines.push(`${s5}cpus: ${ JSON.stringify(spec.cpus) }`);
    if (spec.memory) lines.push(`${s5}memory: ${formatYamlScalar(spec.memory)}`);
  }

  if (spec.command.length > 0) {
    const needsExecArray = spec.command.some((arg) => /[\s"'$\\|&;<>()]/.test(arg));
    if (!needsExecArray) {
      lines.push(`${s2}command: ${formatYamlScalar(spec.command.join(' '))}`);
    } else {
      lines.push(
        `${s2}command: [${spec.command.map((arg) => JSON.stringify(arg)).join(', ')}]`,
      );
    }
  }

  if (spec.namedVolumes.length > 0) {
    lines.push('');
    lines.push('volumes:');
    for (const vol of spec.namedVolumes) {
      lines.push(`${s1}${formatYamlKey(vol)}:`);
    }
  }

  if (customNetwork) {
    lines.push('');
    lines.push('networks:');
    lines.push(`${s1}${formatYamlKey(customNetwork)}:`);
    lines.push(`${s2}external: true`);
  }

  return {
    output: lines.join('\n'),
    error: null,
    warnings: spec.warnings,
    serviceName,
  };
}
