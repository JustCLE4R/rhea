import { CircleAlert, Clock, KeyRound } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DEFAULT_TOTP_PARAMS,
  SAMPLE_OTPAUTH_URI,
  computeTotp,
  formatTotpCode,
  parseOtpAuthUri,
  type TotpAlgorithm,
  type TotpDigits,
  type TotpEvaluation,
  type TotpParams,
} from './logic';
import { toolMeta } from './meta';

const ALG_OPTIONS: readonly { value: TotpAlgorithm; label: string }[] = [
  { value: 'SHA-1', label: 'SHA-1 (RFC 6238 default)' },
  { value: 'SHA-256', label: 'SHA-256' },
];

const DIGIT_OPTIONS = [
  { value: '6', label: '6 digits' },
  { value: '8', label: '8 digits' },
] as const;

export default function TotpAuthenticatorTool() {
  const ids = useId();
  const [rawInput, setRawInput] = useState('');
  const [params, setParams] = useState<TotpParams>(DEFAULT_TOTP_PARAMS);
  const [uriError, setUriError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<TotpEvaluation | null>(null);
  const requestRef = useRef(0);
  const paramsRef = useRef(params);

  useEffect(() => {
    paramsRef.current = params;
  }, [params]);

  function refreshEvaluation(targetParams: TotpParams, nowMs: number = Date.now()) {
    const reqId = ++requestRef.current;
    if (targetParams.secret.trim() === '') {
      setEvaluation(null);
      return;
    }
    void computeTotp(targetParams, nowMs).then((res) => {
      if (reqId === requestRef.current) setEvaluation(res);
    });
  }

  // Tick every second while mounted so countdown and rolling 30s codes stay live.
  useEffect(() => {
    const timer = setInterval(() => {
      if (paramsRef.current.secret.trim() !== '') {
        refreshEvaluation(paramsRef.current, Date.now());
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  function handleInputChange(nextRaw: string) {
    setRawInput(nextRaw);
    if (nextRaw.trim().toLowerCase().startsWith('otpauth://')) {
      const parsed = parseOtpAuthUri(nextRaw);
      setUriError(parsed.error);
      if (parsed.params) {
        setParams(parsed.params);
        refreshEvaluation(parsed.params);
      } else {
        setEvaluation(null);
      }
      return;
    }
    setUriError(null);
    const nextParams: TotpParams = { ...params, secret: nextRaw, issuer: undefined, account: undefined };
    setParams(nextParams);
    refreshEvaluation(nextParams);
  }

  function updateField(patch: Partial<TotpParams>) {
    const next = { ...params, ...patch };
    setParams(next);
    refreshEvaluation(next);
  }

  function reset() {
    requestRef.current += 1;
    setRawInput('');
    setParams(DEFAULT_TOTP_PARAMS);
    setUriError(null);
    setEvaluation(null);
  }

  const displayError = uriError ?? evaluation?.error ?? null;
  const progressPct = evaluation
    ? Math.max(0, Math.min(100, (evaluation.secondsRemaining / params.period) * 100))
    : 0;

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handleInputChange(SAMPLE_OTPAUTH_URI)}
        >
          <KeyRound aria-hidden />
          Load RFC sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-secret`}>Base32 secret or otpauth:// URI</Label>
          <Input
            id={`${ids}-secret`}
            value={rawInput}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="JBSWY3DPEHPK3PXP or otpauth://totp/Issuer:user@example.com?secret=…"
            className="font-mono text-sm"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={displayError ? true : undefined}
          />
          {displayError && (
            <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
              <CircleAlert className="size-4 shrink-0" aria-hidden />
              {displayError}
            </p>
          )}
        </div>

        <OptionsBar>
          <SelectOption
            label="Algorithm"
            value={params.algorithm}
            options={ALG_OPTIONS}
            onValueChange={(algorithm) => updateField({ algorithm })}
            triggerClassName="w-52"
          />
          <SelectOption
            label="Digits"
            value={String(params.digits) as '6' | '8'}
            options={DIGIT_OPTIONS}
            onValueChange={(v) => updateField({ digits: (v === '8' ? 8 : 6) as TotpDigits })}
            triggerClassName="w-28"
          />
          <div className="flex items-center gap-2">
            <Label htmlFor={`${ids}-period`} className="text-sm text-muted-foreground">
              Period (s)
            </Label>
            <Input
              id={`${ids}-period`}
              type="number"
              min={5}
              max={300}
              value={params.period}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 5 && n <= 300) updateField({ period: n });
              }}
              className="h-8 w-20 font-mono text-sm"
            />
          </div>
        </OptionsBar>

        {evaluation?.code && !displayError ? (
          <section
            aria-label="Live TOTP code"
            className="flex flex-col gap-4 rounded-lg border bg-card p-6"
            role="status"
            aria-live="polite"
          >
            {(params.issuer || params.account) && (
              <div className="flex flex-wrap items-center gap-2">
                {params.issuer && <Badge variant="secondary">{params.issuer}</Badge>}
                {params.account && (
                  <span className="font-mono text-xs text-muted-foreground">{params.account}</span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="font-mono text-4xl font-semibold tracking-wider tabular-nums sm:text-5xl">
                {formatTotpCode(evaluation.code)}
              </div>
              <CopyButton value={evaluation.code} label="Copy code" />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span className="flex items-center gap-1.5">
                  <Clock className="size-3.5" aria-hidden />
                  Refreshes in {evaluation.secondsRemaining}s (counter #{evaluation.counter})
                </span>
                {evaluation.nextCode && (
                  <span>
                    Next: <code className="font-mono">{formatTotpCode(evaluation.nextCode)}</code>
                  </span>
                )}
              </div>
            </div>
          </section>
        ) : (
          <div className="rounded-lg border border-dashed bg-card/50 px-4 py-10 text-center text-sm text-muted-foreground">
            Enter a Base32 secret or click <strong>Load RFC sample</strong> to generate live 2FA codes.
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Secrets stay strictly in browser memory — never persisted to storage or transmitted. Note:
          SHA-1 is weak for collision resistance and is included solely for RFC 6238 authenticator
          compatibility.
        </p>
      </div>
    </ToolPageShell>
  );
}
