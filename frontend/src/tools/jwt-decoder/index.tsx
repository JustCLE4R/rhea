import { CircleAlert, Clock, FileKey, ShieldCheck, ShieldX } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  SAMPLE_SECRET,
  SAMPLE_TOKEN,
  decodeJwt,
  getAlgorithm,
  getTimeClaims,
  getTokenStatus,
  isHmacAlgorithm,
  prettyJson,
  verifyHmacSignature,
  type SecretEncoding,
  type TokenStatus,
  type VerifyResult,
} from './logic';
import { toolMeta } from './meta';

const STATUS_BADGES: Record<TokenStatus, { label: string; className: string }> = {
  valid: { label: 'Not expired', className: 'border-success/30 bg-success/10 text-success' },
  expired: { label: 'Expired', className: 'border-destructive/30 bg-destructive/10 text-destructive' },
  'not-yet-valid': { label: 'Not yet valid', className: 'border-warning/30 bg-warning/10 text-warning' },
  'no-expiry': { label: 'No expiry', className: 'border-warning/30 bg-warning/10 text-warning' },
};

const ENCODING_OPTIONS = [
  { value: 'utf8', label: 'UTF-8 text' },
  { value: 'base64', label: 'Base64' },
] as const;

export default function JwtDecoderTool() {
  const id = useId();
  const [token, setToken] = useState('');
  const [secret, setSecret] = useState('');
  const [encoding, setEncoding] = useState<SecretEncoding>('utf8');
  const [verification, setVerification] = useState<VerifyResult | null>(null);
  // Reference time for expiry badges; refreshed whenever the token changes (no impure calls in render).
  const [now, setNow] = useState(() => new Date());
  const requestRef = useRef(0);

  const { decoded, error } = useMemo(() => decodeJwt(token), [token]);
  const claims = decoded ? getTimeClaims(decoded.payload, now) : [];
  const status = decoded ? getTokenStatus(decoded.payload, now) : null;
  const alg = decoded ? getAlgorithm(decoded.header) : null;

  // Verification is async, so it runs from event handlers (not effects); stale results are ignored.
  function runVerification(nextToken: string, nextSecret: string, nextEncoding: SecretEncoding) {
    const request = ++requestRef.current;
    if (nextSecret === '' || nextToken.trim() === '') {
      setVerification(null);
      return;
    }
    void verifyHmacSignature(nextToken, nextSecret, nextEncoding).then((result) => {
      if (request === requestRef.current) setVerification(result);
    });
  }

  function updateToken(next: string) {
    setToken(next);
    setNow(new Date());
    runVerification(next, secret, encoding);
  }

  function updateSecret(next: string) {
    setSecret(next);
    runVerification(token, next, encoding);
  }

  function updateEncoding(next: SecretEncoding) {
    setEncoding(next);
    runVerification(token, secret, next);
  }

  function loadSample() {
    setToken(SAMPLE_TOKEN);
    setNow(new Date());
    setSecret(SAMPLE_SECRET);
    setEncoding('utf8');
    runVerification(SAMPLE_TOKEN, SAMPLE_SECRET, 'utf8');
  }

  function reset() {
    requestRef.current += 1;
    setToken('');
    setSecret('');
    setEncoding('utf8');
    setVerification(null);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={loadSample}>
          <FileKey aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <CodeTextarea
          label="Encoded token"
          value={token}
          onChange={updateToken}
          placeholder="Paste a JWT (eyJhbGciOi…), optionally with a Bearer prefix"
          error={error}
          minHeightClassName="min-h-28"
        />

        {token.trim() !== '' && <JwtColoredSegments rawToken={token} />}

        {decoded && (
          <>
            <div className="flex flex-wrap items-center gap-2" role="status">
              {status && (
                <Badge variant="outline" className={cn('font-medium', STATUS_BADGES[status].className)}>
                  {STATUS_BADGES[status].label}
                </Badge>
              )}
              <Badge variant="secondary" className="font-mono">
                alg: {alg}
              </Badge>
              {typeof decoded.header.typ === 'string' && (
                <Badge variant="secondary" className="font-mono">
                  typ: {decoded.header.typ}
                </Badge>
              )}
            </div>

            <SplitPane>
              <CodeEditor
                label="Header"
                language="json"
                value={prettyJson(decoded.header)}
                readOnly
                minHeightClassName="min-h-44"
              />
              <CodeEditor
                label="Payload"
                language="json"
                value={prettyJson(decoded.payload)}
                readOnly
                minHeightClassName="min-h-44"
              />
            </SplitPane>

            {claims.length > 0 && (
              <section aria-label="Time claims" className="overflow-x-auto rounded-lg border bg-card">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-3 py-2 font-medium">Claim</th>
                      <th className="px-3 py-2 font-medium">Date (local)</th>
                      <th className="px-3 py-2 font-medium">UTC</th>
                      <th className="px-3 py-2 font-medium">Relative</th>
                    </tr>
                  </thead>
                  <tbody>
                    {claims.map((claim) => (
                      <tr key={claim.name} className="border-b last:border-0">
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-1.5">
                            <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                            {claim.label} <code className="font-mono text-xs text-muted-foreground">{claim.name}</code>
                          </span>
                        </td>
                        <td className="px-3 py-2 tabular-nums">{claim.date.toLocaleString()}</td>
                        <td className="px-3 py-2 font-mono text-xs tabular-nums">{claim.date.toISOString()}</td>
                        <td className="px-3 py-2">{claim.relative}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <section aria-label="Signature verification" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <h2 className="text-sm font-medium">Verify signature</h2>
              {alg && isHmacAlgorithm(alg) ? (
                <>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex min-w-60 flex-1 flex-col gap-1.5">
                      <Label htmlFor={`${id}-secret`}>Secret</Label>
                      <Input
                        id={`${id}-secret`}
                        value={secret}
                        onChange={(event) => updateSecret(event.target.value)}
                        placeholder={`${alg} shared secret`}
                        className="font-mono"
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </div>
                    <SelectOption label="Encoding" value={encoding} options={ENCODING_OPTIONS} onValueChange={updateEncoding} />
                  </div>
                  <VerificationStatus result={verification} />
                </>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CircleAlert className="size-4" aria-hidden />
                  {alg === 'none'
                    ? 'This token is unsigned (alg "none"). Never accept such tokens.'
                    : `Local verification supports HS256, HS384 and HS512 only. This token uses ${alg}.`}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Decoding does not prove authenticity. Only a successful signature check does. Everything runs locally.
              </p>
            </section>
          </>
        )}
      </div>
    </ToolPageShell>
  );
}

function JwtColoredSegments({ rawToken }: { rawToken: string }) {
  const trimmed = rawToken.trim();
  const bearerMatch = /^(bearer\s+)/i.exec(trimmed);
  const bearerPrefix = bearerMatch?.[1] ?? '';
  const body = trimmed.slice(bearerPrefix.length);
  const parts = body.split('.');

  const segmentStyles = [
    'text-[var(--syntax-tag)]',
    'text-[var(--syntax-keyword)]',
    'text-[var(--syntax-constant)]',
  ];

  return (
    <section
      aria-label="Color-coded JWT segments"
      className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">Encoded JWT segments</span>
        <div className="flex flex-wrap items-center gap-3 font-medium">
          <span className="flex items-center gap-1.5 text-[var(--syntax-tag)]">
            <span className="size-2 rounded-full bg-[var(--syntax-tag)]" aria-hidden />
            Header
          </span>
          <span className="flex items-center gap-1.5 text-[var(--syntax-keyword)]">
            <span className="size-2 rounded-full bg-[var(--syntax-keyword)]" aria-hidden />
            Payload
          </span>
          <span className="flex items-center gap-1.5 text-[var(--syntax-constant)]">
            <span className="size-2 rounded-full bg-[var(--syntax-constant)]" aria-hidden />
            Signature
          </span>
        </div>
      </div>
      <div className="font-mono text-[13px] leading-relaxed break-all">
        {bearerPrefix && <span className="text-muted-foreground">{bearerPrefix}</span>}
        {parts.map((segment, index) => (
          <span key={index}>
            {index > 0 && <span className="px-0.5 font-bold text-muted-foreground">.</span>}
            <span className={segmentStyles[index] ?? 'text-destructive underline'}>
              {segment}
            </span>
          </span>
        ))}
      </div>
    </section>
  );
}

function VerificationStatus({ result }: { result: VerifyResult | null }) {
  if (!result) {
    return <p className="text-sm text-muted-foreground">Enter the secret to verify the signature.</p>;
  }
  if (result.error) {
    return (
      <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
        <CircleAlert className="size-4" aria-hidden />
        {result.error}
      </p>
    );
  }
  return result.valid ? (
    <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
      <ShieldCheck className="size-4" aria-hidden />
      Signature verified
    </p>
  ) : (
    <p role="status" className="flex items-center gap-2 text-sm font-medium text-destructive">
      <ShieldX className="size-4" aria-hidden />
      Invalid signature (wrong secret or the token was modified)
    </p>
  );
}
