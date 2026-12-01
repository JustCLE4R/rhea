import { AlertTriangle, Ban, Info, Loader2, Send } from 'lucide-react';
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { useSandboxFrame } from '@/components/tool-kit/SandboxFrame';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { KeyValueEditor } from './KeyValueEditor';
import {
  type BodyMode,
  buildRequest,
  createDefaultDraft,
  createSampleDraft,
  explainFailure,
  type FailureKind,
  formatBody,
  HTTP_METHODS,
  type HttpMethod,
  languageForContentType,
  looksBinary,
  parseTimeout,
  type RequestDraft,
  statusTone,
  TIMEOUT_OPTIONS,
  toCurl,
} from './logic';
import { toolMeta } from './meta';

interface SandboxResponse {
  type: 'response';
  id: number;
  status: number;
  statusText: string;
  url: string;
  redirected: boolean;
  responseType: string;
  headers: [string, string][];
  body: string;
  bodyBytes: number;
  truncated: boolean;
  durationMs: number;
}
interface SandboxError {
  type: 'error';
  id: number;
  kind: FailureKind;
  message: string;
}
type SandboxMessage = SandboxResponse | SandboxError;
type SandboxRequest =
  | { type: 'request'; id: number; method: string; url: string; headers: [string, string][]; body: string | null; timeoutMs: number }
  | { type: 'abort'; id: number };

const BODY_MODES: readonly { value: BodyMode; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'json', label: 'JSON' },
  { value: 'text', label: 'Text' },
  { value: 'form', label: 'Form (urlencoded)' },
];

const TONE_CLASSES: Record<ReturnType<typeof statusTone>, string> = {
  success: 'bg-success text-white',
  redirect: 'bg-secondary text-secondary-foreground',
  info: 'bg-secondary text-secondary-foreground',
  'client-error': 'bg-warning text-black',
  'server-error': 'bg-destructive text-white',
  opaque: 'bg-muted text-muted-foreground',
};

export default function ApiRequestBuilderTool() {
  const urlId = useId();
  const [draft, setDraft] = useState<RequestDraft>(() => createDefaultDraft());
  const [timeout, setTimeoutValue] = useState('30000');
  const [pending, setPending] = useState<number | null>(null);
  const [response, setResponse] = useState<SandboxResponse | null>(null);
  const [failure, setFailure] = useState<{ kind: FailureKind; detail: string; url: string } | null>(null);
  const [touched, setTouched] = useState(false);
  const nextId = useRef(1);
  const sentUrl = useRef<string | null>(null);

  const sandbox = useSandboxFrame<SandboxRequest, SandboxMessage>('/sandbox/http-client.html', 'HTTP client sandbox');
  const built = useMemo(() => buildRequest(draft), [draft]);

  // The in-flight request id, readable synchronously from the message listener.
  const pendingRef = useRef<number | null>(null);
  const setPendingId = (id: number | null) => {
    pendingRef.current = id;
    setPending(id);
  };

  const { subscribe } = sandbox;
  useEffect(
    () =>
      subscribe((message) => {
        if (pendingRef.current === null || message.id !== pendingRef.current) return;
        pendingRef.current = null;
        setPending(null);
        if (message.type === 'response') {
          setResponse(message);
          setFailure(null);
        } else {
          setFailure({ kind: message.kind, detail: message.message, url: sentUrl.current ?? '' });
          setResponse(null);
        }
      }),
    [subscribe],
  );

  const update = (patch: Partial<RequestDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    setTouched(true);
    if (!built.request || !sandbox.ready) return;
    const id = nextId.current++;
    sentUrl.current = built.request.url;
    setPendingId(id);
    setResponse(null);
    setFailure(null);
    sandbox.post({ type: 'request', id, ...built.request, timeoutMs: parseTimeout(timeout) });
  };

  const cancel = () => {
    if (pending !== null) sandbox.post({ type: 'abort', id: pending });
  };

  const reset = () => {
    cancel();
    setDraft(createDefaultDraft());
    setTimeoutValue('30000');
    setPendingId(null);
    setResponse(null);
    setFailure(null);
    setTouched(false);
  };

  const contentType = response?.headers.find(([name]) => name === 'content-type')?.[1] ?? null;
  const language = languageForContentType(contentType);
  const binary = response ? looksBinary(contentType, response.body) : false;
  const displayBody = response && !binary ? formatBody(response.body, language) : '';
  const curl = built.request ? toCurl(built.request) : '';
  const pageIsHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const showErrors = touched && built.errors.length > 0;

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button variant="outline" size="sm" onClick={() => setDraft(createSampleDraft())}>
          Load sample
        </Button>
      }
    >
      {sandbox.frame}

      <div role="note" className="flex gap-3 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          Requests go <strong>directly from your browser</strong> to the API (nothing passes through Utilix) from an isolated
          sandbox that never sends this site&apos;s cookies. Browsers enforce CORS, so only APIs that allow cross-origin requests
          return a readable response, and only CORS-exposed response headers are visible. For other APIs, use &quot;Copy as
          cURL&quot;.
        </p>
      </div>

      <form onSubmit={send} className="flex flex-col gap-2" noValidate>
        <Label htmlFor={urlId}>Request</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <SelectOption
            label="Method"
            value={draft.method}
            options={HTTP_METHODS.map((m) => ({ value: m, label: m }))}
            onValueChange={(method: HttpMethod) => update({ method })}
            triggerClassName="w-28 font-mono"
            className="[&>label]:sr-only"
          />
          <Input
            id={urlId}
            value={draft.url}
            onChange={(e) => update({ url: e.target.value })}
            placeholder="https://api.example.com/v1/items"
            spellCheck={false}
            autoComplete="off"
            inputMode="url"
            className="font-mono text-sm sm:flex-1"
            aria-invalid={showErrors || undefined}
          />
          {pending !== null ? (
            <Button type="button" variant="outline" onClick={cancel}>
              <Ban aria-hidden />
              Cancel
            </Button>
          ) : (
            <Button type="submit" disabled={!sandbox.ready || draft.url.trim() === ''}>
              <Send aria-hidden />
              Send
            </Button>
          )}
        </div>
        {showErrors && (
          <ul role="alert" className="list-disc pl-5 text-sm text-destructive">
            {built.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {built.warnings.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-muted-foreground">
            {built.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </form>

      <Tabs defaultValue="params">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="params">Params</TabsTrigger>
            <TabsTrigger value="headers">Headers</TabsTrigger>
            <TabsTrigger value="body">Body</TabsTrigger>
            <TabsTrigger value="curl">cURL</TabsTrigger>
          </TabsList>
          <SelectOption label="Timeout" value={timeout} options={TIMEOUT_OPTIONS} onValueChange={setTimeoutValue} triggerClassName="w-24" />
        </div>
        <TabsContent value="params" className="pt-3">
          <KeyValueEditor label="Query parameter" rows={draft.params} onChange={(params) => update({ params })} />
        </TabsContent>
        <TabsContent value="headers" className="pt-3">
          <KeyValueEditor label="Header" rows={draft.headers} onChange={(headers) => update({ headers })} keyPlaceholder="Header" />
        </TabsContent>
        <TabsContent value="body" className="flex flex-col gap-3 pt-3">
          <SelectOption label="Body" value={draft.bodyMode} options={BODY_MODES} onValueChange={(bodyMode) => update({ bodyMode })} triggerClassName="w-48" />
          {draft.bodyMode === 'json' && (
            <CodeEditor label="JSON body" language="json" value={draft.body} onChange={(body) => update({ body })} placeholder='{ "key": "value" }' minHeight="10rem" />
          )}
          {draft.bodyMode === 'text' && (
            <CodeEditor label="Text body" language="plain" value={draft.body} onChange={(body) => update({ body })} minHeight="10rem" />
          )}
          {draft.bodyMode === 'form' && <KeyValueEditor label="Form field" rows={draft.formRows} onChange={(formRows) => update({ formRows })} />}
        </TabsContent>
        <TabsContent value="curl" className="pt-3">
          {curl ? (
            <div className="flex flex-col gap-2">
              <CopyButton value={curl} label="Copy as cURL" successMessage="cURL command copied" />
              <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs">{curl}</pre>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Enter a valid URL to see the equivalent cURL command.</p>
          )}
        </TabsContent>
      </Tabs>

      <section aria-label="Response" className="flex flex-col gap-3">
        {pending !== null && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Waiting for the response…
          </p>
        )}
        {failure && (
          <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <div className="flex flex-col gap-1">
              <p className="font-medium text-destructive">{explainFailure(failure.kind, failure.url, pageIsHttps)}</p>
              {failure.kind === 'network' && failure.detail && <p className="text-xs text-muted-foreground">Browser message: {failure.detail}</p>}
            </div>
          </div>
        )}
        {response && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
              <Badge className={cn('font-mono', TONE_CLASSES[statusTone(response.status)])}>
                {response.status} {response.statusText}
              </Badge>
              <span className="text-muted-foreground">{response.durationMs} ms</span>
              <span className="text-muted-foreground">· {formatBytes(response.bodyBytes)}</span>
              {response.redirected && <span className="text-muted-foreground">· redirected</span>}
              {response.truncated && <span className="text-warning">· body truncated to 5 MB</span>}
            </div>
            <Tabs defaultValue="body">
              <TabsList>
                <TabsTrigger value="body">Body</TabsTrigger>
                <TabsTrigger value="headers">Headers ({response.headers.length})</TabsTrigger>
              </TabsList>
              <TabsContent value="body" className="pt-3">
                {binary ? (
                  <p className="text-sm text-muted-foreground">Binary response ({contentType ?? 'unknown type'}) — not displayed.</p>
                ) : (
                  <CodeEditor
                    label="Response body"
                    language={language}
                    value={displayBody}
                    readOnly
                    placeholder="(empty body)"
                    minHeight="12rem"
                    maxHeight="32rem"
                    downloadFileName={`response.${language === 'plain' ? 'txt' : language === 'javascript' ? 'js' : language}`}
                  />
                )}
              </TabsContent>
              <TabsContent value="headers" className="pt-3">
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-medium">Name</th>
                        <th scope="col" className="px-3 py-2 font-medium">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {response.headers.map(([name, value]) => (
                        <tr key={name} className="border-t">
                          <td className="px-3 py-1.5 font-mono whitespace-nowrap">{name}</td>
                          <td className="px-3 py-1.5 font-mono break-all">{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Only headers the server exposes via <code>Access-Control-Expose-Headers</code> (plus CORS-safelisted ones) are visible to browsers.
                </p>
              </TabsContent>
            </Tabs>
          </>
        )}
        {!response && !failure && pending === null && (
          <p className="text-sm text-muted-foreground">The response status, headers and body appear here.</p>
        )}
      </section>
    </ToolPageShell>
  );
}
