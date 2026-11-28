import { AlertCircle, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import {
  KEY_ALGORITHMS,
  generateKeypairPem,
  type KeyAlgorithmId,
  type KeypairGenerationResult,
} from './logic';
import { toolMeta } from './meta';

const ALGORITHM_OPTIONS: readonly SelectOptionItem<KeyAlgorithmId>[] = KEY_ALGORITHMS.map(
  (spec) => ({
    value: spec.id,
    label: spec.label,
  }),
);

const DEFAULT_ALGORITHM: KeyAlgorithmId = 'ECDSA-P256';

export default function KeypairGeneratorTool() {
  const [algorithm, setAlgorithm] = useState<KeyAlgorithmId>(DEFAULT_ALGORITHM);
  const [isGenerating, setIsGenerating] = useState(true);
  const [result, setResult] = useState<KeypairGenerationResult | null>(null);

  useEffect(() => {
    let active = true;
    void generateKeypairPem(DEFAULT_ALGORITHM).then((generated) => {
      if (active) {
        setResult(generated);
        setIsGenerating(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleGenerate(targetAlgorithm: KeyAlgorithmId) {
    setIsGenerating(true);
    const next = await generateKeypairPem(targetAlgorithm);
    setResult(next);
    setIsGenerating(false);
  }

  function handleAlgorithmChange(next: KeyAlgorithmId) {
    setAlgorithm(next);
    void handleGenerate(next);
  }

  function handleReset() {
    setAlgorithm(DEFAULT_ALGORITHM);
    void handleGenerate(DEFAULT_ALGORITHM);
  }

  const activeSpec = KEY_ALGORITHMS.find((item) => item.id === algorithm);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        {/* Local Security Notice */}
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs text-muted-foreground dark:bg-emerald-500/10">
          <ShieldCheck
            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden
          />
          <div>
            <span className="font-semibold text-foreground">
              Generated locally — never stored or sent anywhere.
            </span>{' '}
            Keys are created directly inside your browser via{' '}
            <code className="font-mono">crypto.subtle.generateKey</code> and exist only in memory
            until you close or reset this page.
          </div>
        </div>

        {/* Options Bar */}
        <OptionsBar>
          <SelectOption
            label="Algorithm"
            value={algorithm}
            options={ALGORITHM_OPTIONS}
            onValueChange={handleAlgorithmChange}
            disabled={isGenerating}
            triggerClassName="w-64"
          />

          <Button
            type="button"
            onClick={() => void handleGenerate(algorithm)}
            disabled={isGenerating}
          >
            {isGenerating ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <KeyRound aria-hidden />
            )}
            {isGenerating ? 'Generating keypair…' : 'Generate new keypair'}
          </Button>

          {activeSpec && (
            <span className="text-xs text-muted-foreground">{activeSpec.summary}</span>
          )}
        </OptionsBar>

        {/* Error Alert (e.g. if Ed25519 is unsupported in an older Web Crypto runtime) */}
        {result?.error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{result.error}</span>
          </p>
        )}

        {/* Public Key SHA-256 Fingerprint */}
        {result && !result.error && result.fingerprintSha256 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Public Key Fingerprint (SPKI SHA-256)
              </div>
              <div className="truncate font-mono text-xs text-foreground">
                {result.fingerprintSha256}
              </div>
            </div>
            <CopyButton
              value={result.fingerprintSha256}
              label="Copy fingerprint"
              successMessage="Copied SHA-256 fingerprint"
            />
          </div>
        )}

        {/* PEM Outputs */}
        <SplitPane>
          <CodeTextarea
            label="Public Key (SPKI PEM)"
            value={result?.publicKeyPem ?? ''}
            placeholder={isGenerating ? 'Generating public key…' : 'No public key generated.'}
            downloadFileName="public.pem"
            downloadMimeType="application/x-pem-file"
            minHeightClassName="min-h-80"
          />
          <CodeTextarea
            label="Private Key (PKCS#8 PEM)"
            value={result?.privateKeyPem ?? ''}
            placeholder={isGenerating ? 'Generating private key…' : 'No private key generated.'}
            downloadFileName="private.pem"
            downloadMimeType="application/x-pem-file"
            minHeightClassName="min-h-80"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
