import { KeyRound, Loader2, Lock, LockOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { decryptWithPrivateKey, encryptWithPublicKey, type EncryptOutcome, generateRsaKeyPair, importPublicKey, maxPlaintextBytes, type OutputFormat, serializeEnvelope } from './logic';
import { toolMeta } from './meta';

const KEY_SIZES = [
  { value: '2048', label: '2048-bit' },
  { value: '3072', label: '3072-bit' },
  { value: '4096', label: '4096-bit' },
] as const;
const OUTPUT_FORMATS: readonly { value: OutputFormat; label: string }[] = [
  { value: 'envelope', label: 'JSON envelope' },
  { value: 'raw', label: 'Raw Base64 (direct only)' },
];

export default function RsaEncryptionTool() {
  const [publicPem, setPublicPem] = useState('');
  const [privatePem, setPrivatePem] = useState('');
  const [keySize, setKeySize] = useState<'2048' | '3072' | '4096'>('2048');
  const [generating, setGenerating] = useState(false);
  const [plaintext, setPlaintext] = useState('');
  const [allowHybrid, setAllowHybrid] = useState(true);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('envelope');
  const [outcome, setOutcome] = useState<EncryptOutcome | null>(null);
  const [cipherInput, setCipherInput] = useState('');
  const [decrypted, setDecrypted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ tab: 'encrypt' | 'decrypt' | 'keys'; message: string } | null>(null);
  const [keyInfo, setKeyInfo] = useState<{ pem: string; bits: number | null; error: string | null } | null>(null);

  // Inspect the public key (async import) to show the plaintext limit.
  useEffect(() => {
    if (publicPem.trim() === '') return undefined;
    let cancelled = false;
    void importPublicKey(publicPem).then((result) => {
      if (!cancelled) setKeyInfo({ pem: publicPem, bits: result.ok ? result.value.modulusBits : null, error: result.ok ? null : result.error });
    });
    return () => {
      cancelled = true;
    };
  }, [publicPem]);

  const info = keyInfo && keyInfo.pem === publicPem ? keyInfo : null;
  const bytes = new TextEncoder().encode(plaintext).length;
  const limit = info?.bits ? maxPlaintextBytes(info.bits) : null;
  const willUseHybrid = limit !== null && bytes > limit;
  const output = outcome ? (outputFormat === 'raw' && outcome.raw ? outcome.raw : serializeEnvelope(outcome.envelope)) : '';

  const generate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const pair = await generateRsaKeyPair(Number(keySize) as 2048 | 3072 | 4096);
      setPublicPem(pair.publicKeyPem);
      setPrivatePem(pair.privateKeyPem);
    } catch {
      setError({ tab: 'keys', message: 'Key generation failed in this browser.' });
    } finally {
      setGenerating(false);
    }
  };

  const encrypt = async () => {
    setBusy(true);
    setError(null);
    const result = await encryptWithPublicKey(plaintext, publicPem, { allowHybrid });
    setBusy(false);
    if (result.ok) setOutcome(result.value);
    else {
      setOutcome(null);
      setError({ tab: 'encrypt', message: result.error });
    }
  };

  const decrypt = async () => {
    setBusy(true);
    setError(null);
    const result = await decryptWithPrivateKey(cipherInput, privatePem);
    setBusy(false);
    if (result.ok) setDecrypted(result.value);
    else {
      setDecrypted('');
      setError({ tab: 'decrypt', message: result.error });
    }
  };

  const reset = () => {
    setPublicPem('');
    setPrivatePem('');
    setKeySize('2048');
    setPlaintext('');
    setAllowHybrid(true);
    setOutputFormat('envelope');
    setOutcome(null);
    setCipherInput('');
    setDecrypted('');
    setError(null);
  };

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <section aria-label="Keys" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SelectOption label="Test key size" value={keySize} options={KEY_SIZES} onValueChange={setKeySize} triggerClassName="w-28" />
          <Button variant="outline" onClick={() => void generate()} disabled={generating}>
            {generating ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
            Generate key pair
          </Button>
          <span className="text-xs text-muted-foreground">Generated in your browser and kept only in this page.</span>
        </div>
        {error?.tab === 'keys' && (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}
        <SplitPane className="items-start">
          <CodeTextarea
            label="Public key (SPKI PEM) — for encrypting"
            value={publicPem}
            onChange={setPublicPem}
            placeholder={'-----BEGIN PUBLIC KEY-----\n…\n-----END PUBLIC KEY-----'}
            error={info?.error ?? null}
            minHeightClassName="min-h-36"
          />
          <CodeTextarea
            label="Private key (PKCS#8 PEM) — for decrypting"
            value={privatePem}
            onChange={setPrivatePem}
            placeholder={'-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----'}
            minHeightClassName="min-h-36"
            downloadFileName="private-key.pem"
          />
        </SplitPane>
      </section>

      <Tabs defaultValue="encrypt">
        <TabsList>
          <TabsTrigger value="encrypt">Encrypt</TabsTrigger>
          <TabsTrigger value="decrypt">Decrypt</TabsTrigger>
        </TabsList>

        <TabsContent value="encrypt" className="flex flex-col gap-3 pt-4">
          <CodeTextarea label="Plaintext" value={plaintext} onChange={setPlaintext} placeholder="Message to encrypt with the public key…" minHeightClassName="min-h-28" />
          <p role="status" className="text-xs text-muted-foreground">
            {bytes} bytes
            {limit !== null && ` · RSA-OAEP limit for this ${info?.bits}-bit key: ${limit} bytes`}
            {willUseHybrid && (allowHybrid ? ' · will use hybrid RSA + AES-GCM' : ' · too long for direct RSA')}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <ToggleOption label="Hybrid for large text" checked={allowHybrid} onCheckedChange={setAllowHybrid} hint="RSA wraps a random AES-256-GCM key" />
            <SelectOption label="Output" value={outputFormat} options={OUTPUT_FORMATS} onValueChange={setOutputFormat} triggerClassName="w-52" />
            <Button onClick={() => void encrypt()} disabled={busy || publicPem.trim() === ''}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Lock aria-hidden />}
              Encrypt
            </Button>
          </div>
          {error?.tab === 'encrypt' && (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          {outcome && outputFormat === 'raw' && !outcome.raw && <p className="text-xs text-muted-foreground">Raw output is only available for direct (non-hybrid) encryption; showing the envelope.</p>}
          <CodeTextarea label="Ciphertext" value={output} placeholder="The encrypted result appears here." minHeightClassName="min-h-28" downloadFileName="encrypted.txt" />
        </TabsContent>

        <TabsContent value="decrypt" className="flex flex-col gap-3 pt-4">
          <CodeTextarea label="Ciphertext" value={cipherInput} onChange={setCipherInput} placeholder="Paste a JSON envelope or raw Base64 RSA-OAEP ciphertext…" minHeightClassName="min-h-28" />
          <div>
            <Button onClick={() => void decrypt()} disabled={busy || privatePem.trim() === '' || cipherInput.trim() === ''}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <LockOpen aria-hidden />}
              Decrypt
            </Button>
          </div>
          {error?.tab === 'decrypt' && (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          <CodeTextarea label="Decrypted text" value={decrypted} placeholder="The decrypted text appears here." minHeightClassName="min-h-28" />
        </TabsContent>
      </Tabs>

      <div role="note" className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
        <p>
          <strong className="text-foreground">RSA-OAEP with SHA-256</strong> (Web Crypto). RSA can only encrypt k − 2·32 − 2 bytes: 190 bytes for 2048-bit, 318 for 3072-bit,
          446 for 4096-bit keys. For anything larger, hybrid mode encrypts the data with a random AES-256-GCM key and wraps that key with RSA. Raw Base64 output matches{' '}
          <code>openssl pkeyutl -encrypt -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256</code>. Keys never leave your browser.
        </p>
      </div>
    </ToolPageShell>
  );
}
