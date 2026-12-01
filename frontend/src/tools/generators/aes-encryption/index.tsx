import { AlertTriangle, Eye, EyeOff, Loader2, Lock, LockOpen } from 'lucide-react';
import { useId, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { decryptText, DEFAULT_ITERATIONS, encryptText, type OutputFormat, parseEnvelope, passwordStrength, serializeEnvelope, WEAK_ITERATIONS } from './logic';
import { toolMeta } from './meta';

const FORMATS: readonly { value: OutputFormat; label: string }[] = [
  { value: 'base64', label: 'Base64 (compact)' },
  { value: 'json', label: 'JSON (readable)' },
];

function PasswordField({ id, label, value, onChange, showStrength }: { id: string; label: string; value: string; onChange: (v: string) => void; showStrength?: boolean }) {
  const [visible, setVisible] = useState(false);
  const strength = passwordStrength(value);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="font-mono sm:max-w-md"
        />
        <Button type="button" variant="ghost" size="icon" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Hide password' : 'Show password'} title={visible ? 'Hide' : 'Show'}>
          {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </div>
      {showStrength && value !== '' && (
        <div className="flex items-center gap-2 text-xs" role="status">
          <div className="flex gap-1" aria-hidden>
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className={cn('h-1.5 w-8 rounded-full', n <= strength.score ? (strength.score <= 1 ? 'bg-destructive' : strength.score === 2 ? 'bg-warning' : 'bg-success') : 'bg-muted')} />
            ))}
          </div>
          <span className="text-muted-foreground">
            {strength.label} (~{strength.bits} bits)
          </span>
        </div>
      )}
    </div>
  );
}

export default function AesEncryptionTool() {
  const encryptPwId = useId();
  const decryptPwId = useId();
  const [plaintext, setPlaintext] = useState('');
  const [encryptPassword, setEncryptPassword] = useState('');
  const [format, setFormat] = useState<OutputFormat>('base64');
  const [ciphertextOut, setCiphertextOut] = useState('');
  const [cipherInput, setCipherInput] = useState('');
  const [decryptPassword, setDecryptPassword] = useState('');
  const [decrypted, setDecrypted] = useState('');
  const [busy, setBusy] = useState<'encrypt' | 'decrypt' | null>(null);
  const [error, setError] = useState<{ tab: 'encrypt' | 'decrypt'; message: string } | null>(null);

  const parsedInput = cipherInput.trim() === '' ? null : parseEnvelope(cipherInput);
  const weakKdf = parsedInput?.ok && parsedInput.value.iter < WEAK_ITERATIONS;

  const onEncrypt = async () => {
    setBusy('encrypt');
    setError(null);
    const result = await encryptText(plaintext, encryptPassword);
    setBusy(null);
    if (result.ok) setCiphertextOut(serializeEnvelope(result.value, format));
    else {
      setCiphertextOut('');
      setError({ tab: 'encrypt', message: result.error });
    }
  };

  const onDecrypt = async () => {
    setBusy('decrypt');
    setError(null);
    const result = await decryptText(cipherInput, decryptPassword);
    setBusy(null);
    if (result.ok) setDecrypted(result.value);
    else {
      setDecrypted('');
      setError({ tab: 'decrypt', message: result.error });
    }
  };

  const reset = () => {
    setPlaintext('');
    setEncryptPassword('');
    setFormat('base64');
    setCiphertextOut('');
    setCipherInput('');
    setDecryptPassword('');
    setDecrypted('');
    setError(null);
  };

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <Tabs defaultValue="encrypt">
        <TabsList>
          <TabsTrigger value="encrypt">Encrypt</TabsTrigger>
          <TabsTrigger value="decrypt">Decrypt</TabsTrigger>
        </TabsList>

        <TabsContent value="encrypt" className="flex flex-col gap-4 pt-4">
          <CodeTextarea label="Plaintext" value={plaintext} onChange={setPlaintext} placeholder="Text to encrypt…" minHeightClassName="min-h-32" />
          <PasswordField id={encryptPwId} label="Password" value={encryptPassword} onChange={setEncryptPassword} showStrength />
          <div className="flex flex-wrap items-center gap-3">
            <SelectOption label="Output" value={format} options={FORMATS} onValueChange={setFormat} triggerClassName="w-44" />
            <Button onClick={() => void onEncrypt()} disabled={busy !== null || encryptPassword === ''}>
              {busy === 'encrypt' ? <Loader2 className="animate-spin" aria-hidden /> : <Lock aria-hidden />}
              {busy === 'encrypt' ? 'Deriving key…' : 'Encrypt'}
            </Button>
          </div>
          {error?.tab === 'encrypt' && (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          )}
          <CodeTextarea label="Encrypted envelope" value={ciphertextOut} placeholder="The encrypted result appears here." downloadFileName={format === 'json' ? 'encrypted.json' : 'encrypted.txt'} minHeightClassName="min-h-28" />
        </TabsContent>

        <TabsContent value="decrypt" className="flex flex-col gap-4 pt-4">
          <CodeTextarea
            label="Encrypted envelope"
            value={cipherInput}
            onChange={setCipherInput}
            placeholder="Paste the Base64 or JSON envelope…"
            error={parsedInput && !parsedInput.ok ? parsedInput.error : null}
            minHeightClassName="min-h-28"
          />
          {weakKdf && parsedInput?.ok && (
            <p className="flex gap-2 text-sm text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="text-foreground">This envelope uses only {parsedInput.value.iter.toLocaleString()} PBKDF2 iterations, which makes password guessing cheaper.</span>
            </p>
          )}
          <PasswordField id={decryptPwId} label="Password" value={decryptPassword} onChange={setDecryptPassword} />
          <div>
            <Button onClick={() => void onDecrypt()} disabled={busy !== null || !parsedInput?.ok || decryptPassword === ''}>
              {busy === 'decrypt' ? <Loader2 className="animate-spin" aria-hidden /> : <LockOpen aria-hidden />}
              {busy === 'decrypt' ? 'Deriving key…' : 'Decrypt'}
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
          <strong className="text-foreground">How it works:</strong> AES-256-GCM (authenticated encryption) with a key derived from your password by PBKDF2-HMAC-SHA256 ({DEFAULT_ITERATIONS.toLocaleString()}{' '}
          iterations), a fresh random 16-byte salt and 12-byte IV for every encryption, using your browser&apos;s Web Crypto API. Nothing is sent or stored. Security
          depends on the password: a weak password can be guessed offline. Lost passwords cannot be recovered.
        </p>
      </div>
    </ToolPageShell>
  );
}
