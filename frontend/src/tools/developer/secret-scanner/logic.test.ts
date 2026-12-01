import { describe, expect, it } from 'vitest';
import { countBySeverity, formatReport, MAX_INPUT_LENGTH, maskSecret, RULES, SAMPLE_TEXT, scanSecrets, shannonEntropy } from './logic';

// Fixtures are assembled at runtime so this file never contains token-shaped literals.
const j = (...parts: string[]) => parts.join('');
const alnum = (n: number) => Array.from({ length: n }, (_, i) => 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7'[i % 27]).join('');

const ids = (text: string) => scanSecrets(text).findings.map((f) => f.ruleId);

describe('scanSecrets', () => {
  it('returns nothing for empty input', () => {
    expect(scanSecrets('')).toEqual({ findings: [], linesScanned: 0, truncated: false });
    expect(scanSecrets('  \n ').findings).toEqual([]);
  });

  it.each([
    ['private-key', j('-----BEGIN ', 'RSA PRIVATE KEY', '-----')],
    ['aws-access-key-id', j('AKIA', 'IOSFODNN7', 'EXAMPLE')],
    ['aws-secret-access-key', `aws_secret_access_key = ${j('wJalrXUtnFEMI/K7MDENG/', 'bPxRfiCYEXAMPLEKEY')}`],
    ['github-token', j('gh', 'p_', alnum(36))],
    ['github-fine-grained-token', j('github', '_pat_', alnum(82))],
    ['gitlab-token', j('gl', 'pat-', alnum(20))],
    ['slack-token', j('xo', 'xb-', '1234567890-', alnum(24))],
    ['slack-webhook', j('https://hooks.slack', '.com/services/', 'T0123ABCD/B0456EFGH/', alnum(24))],
    ['stripe-live-key', j('sk', '_live_', alnum(24))],
    ['stripe-test-key', j('sk', '_test_', alnum(24))],
    ['google-api-key', j('AI', 'za', alnum(35))],
    ['gcp-service-account', '{ "type": "service_account", "project_id": "x" }'],
    ['openai-key', j('sk-', 'proj-', alnum(24), 'T3Blbk', 'FJ', alnum(24))],
    ['anthropic-key', j('sk-', 'ant-', 'api03-', alnum(90))],
    ['npm-token', j('np', 'm_', alnum(36))],
    ['sendgrid-key', j('SG', '.', alnum(22), '.', alnum(43))],
    ['twilio-key', j('S', 'K', '0123456789abcdef0123456789abcdef')],
    ['jwt', j('eyJ', 'hbGciOiJIUzI1NiJ9', '.eyJ', 'zdWIiOiIxMjM0NTY3ODkwIn0', '.', alnum(43))],
    ['connection-string', j('mongodb+srv', '://admin:', 'hunter2pass', '@cluster0.example.net/db')],
    ['azure-storage-key', j('AccountName=x;AccountKey=', 'A'.repeat(43), 'b'.repeat(43), '==')],
    ['basic-auth-header', 'Authorization: Basic dXNlcjpwYXNzd29yZA=='],
    ['bearer-token', `Authorization: Bearer ${alnum(40)}`],
    ['generic-secret', `client_secret = "${j('9fK2', 'xQ7v', 'Lm4P', 'zR8t')}"`],
  ])('detects %s', (id, text) => {
    expect(ids(text)).toContain(id);
  });

  it('ignores placeholders and low-entropy values', () => {
    expect(ids('password = "changeme"')).toEqual([]);
    expect(ids('API_KEY=${API_KEY}')).toEqual([]);
    expect(ids('token: "<your-token-here>"')).toEqual([]);
    expect(ids('password=aaaaaaaaaaaa')).toEqual([]);
    expect(ids('const passwordHint = "xxxxxxxx";')).toEqual([]);
  });

  it('does not flag ordinary text or near-miss prefixes', () => {
    expect(ids('The AKIA prefix is used by AWS. ghp tokens start with ghp_.')).toEqual([]);
    expect(ids(j('sk', '_live_', 'short'))).toEqual([]);
  });

  it('reports 1-based line/column of the secret value and masks it', () => {
    const text = `line one\n  token = "${j('gh', 'p_', alnum(36))}"`;
    const [finding] = scanSecrets(text).findings;
    expect(finding).toMatchObject({ ruleId: 'github-token', line: 2, column: 12, severity: 'critical' });
    expect(finding?.preview).not.toContain(alnum(36));
    expect(finding?.preview).toMatch(/^ghp_•+\w{4}$/);
  });

  it('keeps one finding per overlapping match, preferring the more severe rule', () => {
    const text = `GITHUB_TOKEN=${j('gh', 'p_', alnum(36))}`;
    const result = scanSecrets(text);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.ruleId).toBe('github-token');
  });

  it('scans the sample', () => {
    const result = scanSecrets(SAMPLE_TEXT);
    const found = result.findings.map((f) => f.ruleId);
    expect(found).toEqual(expect.arrayContaining(['aws-access-key-id', 'aws-secret-access-key', 'github-token', 'connection-string', 'stripe-test-key', 'generic-secret', 'private-key']));
    expect(found.filter((f) => f === 'generic-secret')).toHaveLength(1); // API_KEY=changeme is ignored
    expect(countBySeverity(result.findings).critical).toBeGreaterThanOrEqual(3);
  });

  it('truncates very large input', () => {
    expect(scanSecrets('a'.repeat(MAX_INPUT_LENGTH + 10)).truncated).toBe(true);
  });

  it('uses only valid regular expressions', () => {
    for (const rule of RULES) expect(() => new RegExp(rule.pattern, rule.flags ?? 'g')).not.toThrow();
  });

  it('stays fast on adversarial input (no catastrophic backtracking)', () => {
    const evil = `${'password='.repeat(2000)}${'a'.repeat(50_000)}\n${'eyJ'.repeat(20_000)}`;
    const started = Date.now();
    scanSecrets(evil);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('helpers', () => {
  it('computes Shannon entropy', () => {
    expect(shannonEntropy('')).toBe(0);
    expect(shannonEntropy('aaaa')).toBe(0);
    expect(shannonEntropy('ab')).toBe(1);
    expect(shannonEntropy('abcd')).toBe(2);
  });

  it('masks values', () => {
    expect(maskSecret('short')).toBe('•••••');
    expect(maskSecret('0123456789')).toBe('01••••••89');
    expect(maskSecret('abcdefghijklmnopqrstuvwxyz')).toBe('abcd••••••••••••wxyz');
  });

  it('formats a masked report', () => {
    expect(formatReport({ findings: [], linesScanned: 1, truncated: false })).toBe('No secrets found.');
    const report = formatReport(scanSecrets(j('AKIA', 'IOSFODNN7', 'EXAMPLE')));
    expect(report).toBe('[HIGH] AWS access key ID at line 1, column 1: AKIA••••••••••••MPLE');
  });
});
