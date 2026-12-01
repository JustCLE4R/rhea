import { CheckCircle2, CircleAlert, XCircle } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { JsonTree } from './JsonTree';
import {
  analyzeCookies,
  checkSecurityHeaders,
  corsHeaders,
  detectBodyLanguage,
  getHeader,
  type HttpHeader,
  parseJsonBody,
  parseRawResponse,
  SAMPLE_RESPONSE,
  summarizeCaching,
} from './logic';
import { toolMeta } from './meta';

function statusClass(status: number): string {
  if (status < 300) return 'bg-success text-white';
  if (status < 400) return 'bg-secondary text-secondary-foreground';
  if (status < 500) return 'bg-warning text-black';
  return 'bg-destructive text-white';
}

function HeaderTable({ headers, caption }: { headers: readonly HttpHeader[]; caption: string }) {
  if (headers.length === 0) return <p className="text-sm text-muted-foreground">No headers.</p>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Name</th>
            <th scope="col" className="px-3 py-2 font-medium">Value</th>
          </tr>
        </thead>
        <tbody>
          {headers.map((h, i) => (
            <tr key={`${h.name}-${i}`} className="border-t">
              <td className="px-3 py-1.5 font-mono whitespace-nowrap">{h.name}</td>
              <td className="px-3 py-1.5 font-mono break-all">{h.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ApiResponseViewerTool() {
  const [raw, setRaw] = useState('');
  const deferred = useDeferredValue(raw);
  const parsed = useMemo(() => parseRawResponse(deferred), [deferred]);
  const final = parsed.final;

  const contentType = final ? getHeader(final.headers, 'content-type') : null;
  const language = final ? detectBodyLanguage(contentType, final.body) : 'plain';
  const json = useMemo(() => (final && language === 'json' ? parseJsonBody(final.body) : null), [final, language]);
  const bodyText = json && !json.error ? json.pretty : (final?.body ?? '');
  const insights = useMemo(() => {
    if (!final) return null;
    return {
      cookies: analyzeCookies(final.headers),
      security: checkSecurityHeaders(final.headers),
      cors: corsHeaders(final.headers),
      caching: summarizeCaching(final.headers),
    };
  }, [final]);

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => setRaw('')}
      actions={
        <Button variant="outline" size="sm" onClick={() => setRaw(SAMPLE_RESPONSE)}>
          Load sample
        </Button>
      }
    >
      <CodeTextarea
        label="Raw HTTP response"
        value={raw}
        onChange={setRaw}
        placeholder={'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"hello":"world"}\n\nTip: curl -i <url> prints the status line, headers and body.'}
        error={parsed.errors[0] ?? null}
        minHeightClassName="min-h-40"
      />

      {parsed.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" aria-label="Warnings">
          {parsed.warnings.map((w) => (
            <li key={w} className="flex gap-2 text-warning">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="text-foreground">{w}</span>
            </li>
          ))}
        </ul>
      )}

      {final && insights ? (
        <section aria-label="Parsed response" className="flex flex-col gap-4">
          {parsed.chain.length > 1 && (
            <ol className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" aria-label="Response chain">
              {parsed.chain.map((r, i) => (
                <li key={i} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden>→</span>}
                  <Badge variant="outline" className="font-mono">
                    {r.status} {r.statusText}
                  </Badge>
                  {getHeader(r.headers, 'location') && <span className="font-mono break-all">{getHeader(r.headers, 'location')}</span>}
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
            <Badge className={cn('font-mono', statusClass(final.status))}>
              {final.status} {final.statusText}
            </Badge>
            <span className="text-muted-foreground">{final.httpVersion}</span>
            <span className="text-muted-foreground">· {final.headers.length} headers</span>
            <span className="text-muted-foreground">· body {formatBytes(new TextEncoder().encode(final.body).length)}</span>
            {contentType && <span className="font-mono text-xs text-muted-foreground">· {contentType}</span>}
          </div>

          <Tabs defaultValue={language === 'json' && json && !json.error ? 'tree' : 'body'}>
            <TabsList>
              {language === 'json' && json && !json.error && <TabsTrigger value="tree">Tree</TabsTrigger>}
              <TabsTrigger value="body">Body</TabsTrigger>
              <TabsTrigger value="headers">Headers</TabsTrigger>
              <TabsTrigger value="insights">Insights</TabsTrigger>
            </TabsList>
            {language === 'json' && json && !json.error && (
              <TabsContent value="tree" className="pt-3">
                <JsonTree value={json.value} />
              </TabsContent>
            )}
            <TabsContent value="body" className="pt-3">
              <CodeEditor
                label={`Body (${language.toUpperCase()})`}
                language={language}
                value={bodyText}
                readOnly
                placeholder="(empty body)"
                minHeight="12rem"
                maxHeight="32rem"
                error={json?.error ? `Body is labelled JSON but does not parse: ${json.error}` : null}
                downloadFileName={`body.${language === 'plain' ? 'txt' : language === 'javascript' ? 'js' : language}`}
              />
            </TabsContent>
            <TabsContent value="headers" className="pt-3">
              <HeaderTable headers={final.headers} caption="Response headers" />
            </TabsContent>
            <TabsContent value="insights" className="flex flex-col gap-5 pt-3 text-sm">
              <div className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">Security headers</h2>
                <ul className="flex flex-col gap-1.5">
                  {insights.security.map((check) => (
                    <li key={check.header} className="flex gap-2">
                      {check.present ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Present" />
                      ) : (
                        <XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Missing" />
                      )}
                      <span>
                        <span className="font-mono text-xs">{check.header}</span>
                        <span className="text-muted-foreground"> — {check.present ? (check.value ?? '') : check.advice}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold">Caching</h2>
                <p className="text-muted-foreground">{insights.caching.summary}</p>
              </div>
              <div className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">CORS</h2>
                {insights.cors.length > 0 ? (
                  <HeaderTable headers={insights.cors} caption="CORS headers" />
                ) : (
                  <p className="text-muted-foreground">No Access-Control-* headers: browsers on other sites cannot read this response.</p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">Cookies ({insights.cookies.length})</h2>
                {insights.cookies.length === 0 ? (
                  <p className="text-muted-foreground">No Set-Cookie headers.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {insights.cookies.map((cookie, i) => (
                      <li key={`${cookie.name}-${i}`} className="rounded-md border p-2">
                        <p className="font-mono text-xs">
                          {cookie.name} <span className="text-muted-foreground">{cookie.attributes.join('; ')}</span>
                        </p>
                        {cookie.issues.length > 0 ? (
                          <ul className="mt-1 list-disc pl-5 text-xs text-warning">
                            {cookie.issues.map((issue) => (
                              <li key={issue}>
                                <span className="text-foreground">{issue}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-xs text-success">HttpOnly, Secure and SameSite are set.</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </section>
      ) : (
        parsed.errors.length === 0 && <p className="text-sm text-muted-foreground">The status, headers, body tree and header insights appear here.</p>
      )}
    </ToolPageShell>
  );
}
