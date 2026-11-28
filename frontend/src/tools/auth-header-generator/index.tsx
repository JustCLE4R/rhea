import { CircleAlert, RefreshCw } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_API_KEY_OPTIONS,
  computeWebhookHmac,
  decodeBasicAuth,
  encodeBasicAuth,
  generateApiKeys,
  type ApiKeyOptions,
  type SecretEncodingFormat,
  type WebhookSignatureResult,
} from './logic';
import { toolMeta } from './meta';

const FORMAT_OPTIONS: readonly { value: SecretEncodingFormat; label: string }[] = [
  { value: 'base64url', label: 'Base64URL' },
  { value: 'hex', label: 'Hexadecimal' },
  { value: 'alphanumeric', label: 'Alphanumeric (A–Z, a–z, 0–9)' },
];

export default function AuthHeaderGeneratorTool() {
  const ids = useId();
  const [tab, setTab] = useState<'basic' | 'keys'>('basic');

  // Basic Auth
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [decodeInput, setDecodeInput] = useState('');

  const encodedBasic = useMemo(() => encodeBasicAuth(username, password), [username, password]);
  const decodedBasic = useMemo(() => decodeBasicAuth(decodeInput), [decodeInput]);

  // API keys & Webhook HMAC
  const [keyOpts, setKeyOpts] = useState<ApiKeyOptions>(DEFAULT_API_KEY_OPTIONS);
  const [keyBatch, setKeyBatch] = useState(() => generateApiKeys(DEFAULT_API_KEY_OPTIONS));

  const [hmacSecret, setHmacSecret] = useState('');
  const [hmacPayload, setHmacPayload] = useState('{"event":"invoice.paid","id":"evt_123"}');
  const [hmacResult, setHmacResult] = useState<WebhookSignatureResult | null>(null);
  const hmacReqRef = useRef(0);

  function updateKeys(next: ApiKeyOptions) {
    setKeyOpts(next);
    setKeyBatch(generateApiKeys(next));
  }

  function runHmac(nextSecret: string, nextPayload: string) {
    const req = ++hmacReqRef.current;
    if (nextSecret === '') {
      setHmacResult(null);
      return;
    }
    void computeWebhookHmac(nextSecret, nextPayload).then((res) => {
      if (req === hmacReqRef.current) setHmacResult(res);
    });
  }

  function reset() {
    hmacReqRef.current += 1;
    setTab('basic');
    setUsername('');
    setPassword('');
    setDecodeInput('');
    updateKeys(DEFAULT_API_KEY_OPTIONS);
    setHmacSecret('');
    setHmacPayload('{"event":"invoice.paid","id":"evt_123"}');
    setHmacResult(null);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        tab === 'keys' ? (
          <Button type="button" size="sm" onClick={() => updateKeys(keyOpts)}>
            <RefreshCw aria-hidden />
            Regenerate keys
          </Button>
        ) : undefined
      }
    >
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v === 'keys' ? 'keys' : 'basic')}
        className="gap-4"
      >
        <TabsList aria-label="Auth utility mode">
          <TabsTrigger value="basic">Basic Auth</TabsTrigger>
          <TabsTrigger value="keys">API Keys &amp; HMAC</TabsTrigger>
        </TabsList>

        <TabsContent value="basic" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section
            aria-label="Encode Basic Auth"
            className="flex flex-col gap-4 rounded-lg border bg-card p-4"
          >
            <h2 className="text-sm font-medium">Build Authorization header</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-user`}>Username</Label>
              <Input
                id={`${ids}-user`}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="api_client"
                className="font-mono"
                autoComplete="off"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-pass`}>Password / token</Label>
              <Input
                id={`${ids}-pass`}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="secret_password"
                className="font-mono"
                autoComplete="off"
              />
            </div>

            {encodedBasic.error ? (
              <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                <CircleAlert className="size-4 shrink-0" aria-hidden />
                {encodedBasic.error}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">HTTP Header</span>
                  <CopyButton value={encodedBasic.header} label="Copy header" variant="ghost" />
                </div>
                <code className="block min-h-10 rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs break-all">
                  {encodedBasic.header || (
                    <span className="text-muted-foreground">
                      Authorization: Basic … appears here
                    </span>
                  )}
                </code>
              </div>
            )}
          </section>

          <section
            aria-label="Decode Basic Auth"
            className="flex flex-col gap-4 rounded-lg border bg-card p-4"
          >
            <h2 className="text-sm font-medium">Decode Authorization header</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-dec`}>Header or Base64 token</Label>
              <Input
                id={`${ids}-dec`}
                value={decodeInput}
                onChange={(e) => setDecodeInput(e.target.value)}
                placeholder="Authorization: Basic dXNlcjpwYXNz"
                className="font-mono text-xs"
                spellCheck={false}
                autoComplete="off"
                aria-invalid={decodedBasic.error ? true : undefined}
              />
            </div>

            {decodedBasic.error ? (
              <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                <CircleAlert className="size-4 shrink-0" aria-hidden />
                {decodedBasic.error}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border bg-muted/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Username</span>
                    <CopyButton value={decodedBasic.username} variant="ghost" />
                  </div>
                  <p className="mt-1 font-mono text-sm break-all">
                    {decodedBasic.username || <span className="text-muted-foreground">—</span>}
                  </p>
                </div>
                <div className="rounded-md border bg-muted/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Password</span>
                    <CopyButton value={decodedBasic.password} variant="ghost" />
                  </div>
                  <p className="mt-1 font-mono text-sm break-all">
                    {decodedBasic.password || <span className="text-muted-foreground">—</span>}
                  </p>
                </div>
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="keys" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
            <section
              aria-label="API key options"
              className="flex flex-col gap-4 rounded-lg border bg-card p-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-prefix`}>Key prefix</Label>
                <Input
                  id={`${ids}-prefix`}
                  value={keyOpts.prefix}
                  onChange={(e) => updateKeys({ ...keyOpts, prefix: e.target.value })}
                  placeholder="sk_live_"
                  className="font-mono text-sm"
                  spellCheck={false}
                />
              </div>

              <SelectOption
                label="Encoding"
                value={keyOpts.format}
                options={FORMAT_OPTIONS}
                onValueChange={(format) => updateKeys({ ...keyOpts, format })}
                triggerClassName="w-44"
                className="justify-between"
              />

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor={`${ids}-bytes`}>Random bytes / length</Label>
                  <span className="font-mono tabular-nums">{keyOpts.byteLength}</span>
                </div>
                <Slider
                  id={`${ids}-bytes`}
                  min={12}
                  max={64}
                  step={4}
                  value={[keyOpts.byteLength]}
                  onValueChange={([byteLength]) =>
                    byteLength !== undefined && updateKeys({ ...keyOpts, byteLength })
                  }
                  aria-label="Secret length"
                />
              </div>
            </section>

            <section aria-label="Generated API keys" className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Generated API keys</span>
                <CopyButton value={keyBatch.keys.join('\n')} label="Copy all" />
              </div>
              {keyBatch.error ? (
                <p role="alert" className="text-sm text-destructive">
                  {keyBatch.error}
                </p>
              ) : (
                <ol className="flex flex-col divide-y rounded-lg border bg-card">
                  {keyBatch.keys.map((keyVal, idx) => (
                    <li key={`${idx}-${keyVal}`} className="flex items-center gap-3 px-3 py-2">
                      <code className="min-w-0 flex-1 font-mono text-xs break-all select-all">
                        {keyVal}
                      </code>
                      <CopyButton value={keyVal} variant="ghost" />
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <section
            aria-label="HMAC-SHA256 webhook signer"
            className="flex flex-col gap-4 rounded-lg border bg-card p-4"
          >
            <h2 className="text-sm font-medium">HMAC-SHA256 Webhook Signature</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-whsec`}>Signing secret</Label>
              <Input
                id={`${ids}-whsec`}
                value={hmacSecret}
                onChange={(e) => {
                  setHmacSecret(e.target.value);
                  runHmac(e.target.value, hmacPayload);
                }}
                placeholder="whsec_…"
                className="font-mono text-sm"
                autoComplete="off"
              />
            </div>
            <CodeTextarea
              label="Payload body"
              value={hmacPayload}
              onChange={(val) => {
                setHmacPayload(val);
                runHmac(hmacSecret, val);
              }}
              minHeightClassName="min-h-24"
            />
            {hmacResult?.headerValue && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border bg-muted/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Hex signature header</span>
                    <CopyButton value={hmacResult.headerValue} variant="ghost" />
                  </div>
                  <code className="mt-1 block font-mono text-xs break-all">
                    {hmacResult.headerValue}
                  </code>
                </div>
                <div className="rounded-md border bg-muted/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Base64 digest</span>
                    <CopyButton value={hmacResult.base64Signature} variant="ghost" />
                  </div>
                  <code className="mt-1 block font-mono text-xs break-all">
                    {hmacResult.base64Signature}
                  </code>
                </div>
              </div>
            )}
          </section>

          <p className="text-xs text-muted-foreground">
            Generated locally via Web Crypto. Credentials and keys are never stored or sent anywhere.
          </p>
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
