/**
 * Pure, local secret scanner: curated provider rules + Shannon-entropy checks for generic
 * credentials. Runs inside a Web Worker in the UI (terminated on timeout) but has no DOM
 * dependencies, so it is fully unit-tested. Findings are masked; raw secrets are never logged.
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export interface SecretRule {
  id: string;
  name: string;
  severity: Severity;
  /** Global regex source. Group 1, when present, is the secret value to mask/evaluate. */
  pattern: string;
  flags?: string;
  /** Minimum Shannon entropy (bits/char) for the captured value, to cut false positives. */
  minEntropy?: number;
  description: string;
}

export interface Finding {
  ruleId: string;
  name: string;
  severity: Severity;
  line: number;
  column: number;
  /** Masked value, e.g. `AKIA…MPLE`. */
  preview: string;
  length: number;
  entropy: number;
  description: string;
}

export interface ScanResult {
  findings: Finding[];
  linesScanned: number;
  truncated: boolean;
}

export const MAX_INPUT_LENGTH = 2_000_000;
export const MAX_FINDINGS = 1000;

export const SEVERITY_ORDER: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

const ASSIGN = String.raw`\s*[:=]\s*["']?`;

export const RULES: readonly SecretRule[] = [
  { id: 'private-key', name: 'Private key', severity: 'critical', pattern: String.raw`-----BEGIN ((?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?)-----`, description: 'PEM private key header. Anyone with the key can impersonate its owner.' },
  { id: 'aws-access-key-id', name: 'AWS access key ID', severity: 'high', pattern: String.raw`\b((?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16})\b`, description: 'AWS access key ID; usually paired with a secret access key.' },
  { id: 'aws-secret-access-key', name: 'AWS secret access key', severity: 'critical', pattern: String.raw`(?:aws.{0,20}(?:secret|private).{0,20}?)${ASSIGN}([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])`, flags: 'gi', minEntropy: 4, description: 'AWS secret access key.' },
  { id: 'github-token', name: 'GitHub token', severity: 'critical', pattern: String.raw`\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36})\b`, description: 'GitHub personal access / OAuth / app token.' },
  { id: 'github-fine-grained-token', name: 'GitHub fine-grained token', severity: 'critical', pattern: String.raw`\b(github_pat_[A-Za-z0-9_]{82})\b`, description: 'GitHub fine-grained personal access token.' },
  { id: 'gitlab-token', name: 'GitLab token', severity: 'critical', pattern: String.raw`\b(glpat-[A-Za-z0-9_-]{20,})\b`, description: 'GitLab personal access token.' },
  { id: 'slack-token', name: 'Slack token', severity: 'high', pattern: String.raw`\b(xox[abposr]-[A-Za-z0-9-]{10,})\b`, description: 'Slack bot/user/app token.' },
  { id: 'slack-webhook', name: 'Slack webhook URL', severity: 'medium', pattern: String.raw`(https://hooks\.slack\.com/services/T[A-Za-z0-9]+/B[A-Za-z0-9]+/[A-Za-z0-9]+)`, description: 'Incoming webhook: anyone can post messages to the channel.' },
  { id: 'stripe-live-key', name: 'Stripe live secret key', severity: 'critical', pattern: String.raw`\b((?:sk|rk)_live_[A-Za-z0-9]{20,})\b`, description: 'Stripe live secret/restricted key — can move real money.' },
  { id: 'stripe-test-key', name: 'Stripe test secret key', severity: 'low', pattern: String.raw`\b((?:sk|rk)_test_[A-Za-z0-9]{20,})\b`, description: 'Stripe test-mode key (no real funds, but still private).' },
  { id: 'google-api-key', name: 'Google API key', severity: 'high', pattern: String.raw`\b(AIza[0-9A-Za-z_-]{35})\b`, description: 'Google Cloud / Maps / Firebase API key.' },
  { id: 'gcp-service-account', name: 'GCP service account key', severity: 'critical', pattern: String.raw`"type"\s*:\s*"(service_account)"`, description: 'Google Cloud service-account JSON (contains a private key).' },
  { id: 'openai-key', name: 'OpenAI API key', severity: 'critical', pattern: String.raw`\b(sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,})\b`, description: 'OpenAI API key.' },
  { id: 'anthropic-key', name: 'Anthropic API key', severity: 'critical', pattern: String.raw`\b(sk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{80,})`, description: 'Anthropic API key.' },
  { id: 'npm-token', name: 'npm access token', severity: 'high', pattern: String.raw`\b(npm_[A-Za-z0-9]{36})\b`, description: 'npm access token (can publish packages).' },
  { id: 'sendgrid-key', name: 'SendGrid API key', severity: 'high', pattern: String.raw`\b(SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})\b`, description: 'SendGrid API key.' },
  { id: 'twilio-key', name: 'Twilio API key', severity: 'high', pattern: String.raw`\b(SK[0-9a-fA-F]{32})\b`, description: 'Twilio API key SID.' },
  { id: 'jwt', name: 'JSON Web Token', severity: 'medium', pattern: String.raw`\b(eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,})`, description: 'JWT — may grant access until it expires.' },
  { id: 'connection-string', name: 'Database URL with password', severity: 'high', pattern: String.raw`\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql)://[^\s:@/"']+:([^\s@/"']{3,})@`, flags: 'gi', description: 'Connection string with an embedded password.' },
  { id: 'azure-storage-key', name: 'Azure storage account key', severity: 'critical', pattern: String.raw`AccountKey=([A-Za-z0-9+/]{86}==)`, description: 'Azure Storage account key.' },
  { id: 'basic-auth-header', name: 'Basic auth credentials', severity: 'medium', pattern: String.raw`\bAuthorization\s*:\s*Basic\s+([A-Za-z0-9+/]{8,}={0,2})`, flags: 'gi', description: 'Base64-encoded username:password.' },
  { id: 'bearer-token', name: 'Bearer token', severity: 'medium', pattern: String.raw`\bAuthorization\s*:\s*Bearer\s+([A-Za-z0-9._~+/-]{20,}=*)`, flags: 'gi', minEntropy: 3.5, description: 'Bearer token in an Authorization header.' },
  {
    id: 'generic-secret',
    name: 'Possible hard-coded secret',
    severity: 'medium',
    pattern: String.raw`\b(?:password|passwd|pwd|secret|client_?secret|api_?key|apikey|access_?token|auth_?token|private_?key|token)\b["']?${ASSIGN}([^\s"'\`,;]{8,})`,
    flags: 'gi',
    minEntropy: 3.2,
    description: 'Credential-like variable assigned a high-entropy value.',
  },
];

/** Shannon entropy in bits per character. */
export function shannonEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  const length = [...value].length;
  for (const count of counts.values()) {
    const p = count / length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/** `AKIA…MPLE`-style preview that never reveals the whole secret. */
export function maskSecret(value: string): string {
  const chars = [...value];
  if (chars.length <= 8) return '•'.repeat(chars.length);
  const keep = chars.length >= 16 ? 4 : 2;
  return `${chars.slice(0, keep).join('')}${'•'.repeat(Math.min(12, chars.length - keep * 2))}${chars.slice(-keep).join('')}`;
}

const PLACEHOLDER = /^(x+|\*+|<[^>]*>|\$\{[^}]*\}|\{\{[^}]*\}\}|your[_-]?\w*|changeme|example\w*|placeholder|dummy|redacted|null|undefined|true|false|password|secret|\.{3,})$/i;

function lineIndex(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function locate(starts: readonly number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((starts[mid] ?? 0) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - (starts[lo] ?? 0) + 1 };
}

export function scanSecrets(text: string, rules: readonly SecretRule[] = RULES): ScanResult {
  if (text.trim() === '') return { findings: [], linesScanned: 0, truncated: false };
  const input = text.length > MAX_INPUT_LENGTH ? text.slice(0, MAX_INPUT_LENGTH) : text;
  const starts = lineIndex(input);
  const raw: (Finding & { start: number; end: number })[] = [];

  for (const rule of rules) {
    const regex = new RegExp(rule.pattern, rule.flags ?? 'g');
    for (const match of input.matchAll(regex)) {
      const value = match[1] ?? match[0];
      if (rule.id === 'generic-secret' && PLACEHOLDER.test(value)) continue;
      const entropy = shannonEntropy(value);
      if (rule.minEntropy !== undefined && entropy < rule.minEntropy) continue;
      const valueOffset = (match.index ?? 0) + Math.max(0, match[0].indexOf(value));
      const { line, column } = locate(starts, valueOffset);
      raw.push({
        ruleId: rule.id,
        name: rule.name,
        severity: rule.severity,
        line,
        column,
        preview: rule.id === 'private-key' || rule.id === 'gcp-service-account' ? value : maskSecret(value),
        length: [...value].length,
        entropy: Math.round(entropy * 100) / 100,
        description: rule.description,
        start: valueOffset,
        end: valueOffset + value.length,
      });
      if (raw.length > MAX_FINDINGS * 4) break;
    }
  }

  // Drop overlapping duplicates, keeping the most severe (then most specific = earlier rule).
  const rank = (f: Finding) => SEVERITY_ORDER.indexOf(f.severity);
  raw.sort((a, b) => a.start - b.start || rank(a) - rank(b));
  const kept: typeof raw = [];
  for (const finding of raw) {
    const overlap = kept.find((k) => finding.start < k.end && k.start < finding.end);
    if (!overlap) kept.push(finding);
    else if (rank(finding) < rank(overlap)) kept[kept.indexOf(overlap)] = finding;
  }
  const findings = kept.slice(0, MAX_FINDINGS).map(({ start: _start, end: _end, ...finding }) => finding);
  return { findings, linesScanned: starts.length, truncated: text.length > MAX_INPUT_LENGTH || kept.length > MAX_FINDINGS };
}

export function countBySeverity(findings: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

/** Plain-text report with masked values only (safe to paste into a ticket). */
export function formatReport(result: ScanResult): string {
  if (result.findings.length === 0) return 'No secrets found.';
  return result.findings.map((f) => `[${f.severity.toUpperCase()}] ${f.name} at line ${f.line}, column ${f.column}: ${f.preview}`).join('\n');
}

// The sample is assembled at runtime so this source file itself never contains a token-shaped
// string (keeps GitHub push protection and other scanners from flagging the repository).
const join = (...parts: string[]) => parts.join('');
export const SAMPLE_TEXT = [
  '# .env — committed by accident',
  `AWS_ACCESS_KEY_ID=${join('AKIA', 'IOSFODNN7', 'EXAMPLE')}`,
  `AWS_SECRET_ACCESS_KEY=${join('wJalrXUtnFEMI/K7MDENG/', 'bPxRfiCYEXAMPLEKEY')}`,
  `GITHUB_TOKEN=${join('gh', 'p_', '1a2B3c4D5e6F7g8H9i0J', 'kLmNoPqRsTuVwXyZ')}`,
  `DATABASE_URL=${join('postgres', '://app:', 'S3cr3t-P4ss', '@db.internal:5432/app')}`,
  'API_KEY=changeme',
  '',
  'const config = {',
  `  stripeKey: "${join('sk', '_test_', '4eC39HqLyjWDarjtT1zdp7dc')}",`,
  `  password: "${join('Tr0ub4dor', '&3-horse-battery')}",`,
  '};',
  '',
  join('-----BEGIN ', 'OPENSSH PRIVATE KEY', '-----'),
].join('\n');
