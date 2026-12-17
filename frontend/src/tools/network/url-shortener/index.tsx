import type { CreateShortLinkResponse, ShortLink, ShortLinkExpiry } from '@rhea/shared';
import { AlertTriangle, Download, ExternalLink, Eye, KeyRound, Link2, Loader2, LogIn, MousePointerClick, ServerCog, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadText } from '@/lib/download';
import { createShortLink, deleteShortLink, fetchHealth, getShortLink, SIGN_IN_URL, toFriendlyError } from './api';
import {
  aliasError,
  checkTargetUrl,
  DEFAULT_SITE_HOSTS,
  describeExpiry,
  EXPIRY_OPTIONS,
  type FriendlyError,
  normalizeAlias,
  ownerTokenFile,
  ownerTokenFileName,
  parseShortCode,
  shortUrl,
} from './logic';
import { toolMeta } from './meta';

type TabValue = 'create' | 'manage';

function ErrorAlert({ error }: { error: FriendlyError }) {
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
      <span className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {error.message}
      </span>
      {error.needsSignIn && (
        <Button asChild size="sm" variant="outline" className="shrink-0">
          <a href={SIGN_IN_URL} target="_blank" rel="noopener">
            <LogIn aria-hidden />
            Sign in (new tab)
          </a>
        </Button>
      )}
    </div>
  );
}

function LinkFacts({ link, url, now }: { link: ShortLink; url: string; now: Date }) {
  const expiry = describeExpiry(link.expiresAt, now);
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="text-muted-foreground">Short link</dt>
      <dd className="break-all font-mono">{url}</dd>
      <dt className="text-muted-foreground">Destination</dt>
      <dd className="break-all">{link.targetUrl}</dd>
      <dt className="text-muted-foreground">Previews</dt>
      <dd className="flex items-center gap-1.5 tabular-nums" title="Times the preview page was opened (link-preview bots in chat apps count too)">
        <Eye className="size-3.5 text-muted-foreground" aria-hidden />
        {link.previewCount.toLocaleString('en')}
      </dd>
      <dt className="text-muted-foreground">Continued</dt>
      <dd className="flex items-center gap-1.5 tabular-nums" title="Visitors who pressed Continue and went to the destination">
        <MousePointerClick className="size-3.5 text-muted-foreground" aria-hidden />
        {link.clickCount.toLocaleString('en')}
      </dd>
      <dt className="text-muted-foreground">Expiry</dt>
      <dd>
        <Badge variant={expiry.state === 'expired' ? 'destructive' : 'secondary'} title={link.expiresAt ?? undefined}>
          {expiry.label}
        </Badge>
      </dd>
    </dl>
  );
}

export default function UrlShortenerTool() {
  const ids = { url: useId(), alias: useId(), code: useId(), token: useId() };
  const origin = window.location.origin;
  const siteHosts = useMemo(() => [...DEFAULT_SITE_HOSTS, window.location.hostname], []);

  const [tab, setTab] = useState<TabValue>('create');
  const [health, setHealth] = useState<'unknown' | 'ok' | 'disabled'>('unknown');
  const [now, setNow] = useState(() => new Date());

  // Create
  const [url, setUrl] = useState('');
  const [useAlias, setUseAlias] = useState(false);
  const [alias, setAlias] = useState('');
  const [expiresIn, setExpiresIn] = useState<ShortLinkExpiry>('never');
  const [submitted, setSubmitted] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<FriendlyError | null>(null);
  const [created, setCreated] = useState<CreateShortLinkResponse | null>(null);

  // Manage
  const [manageInput, setManageInput] = useState('');
  const [manageToken, setManageToken] = useState('');
  const [manageBusy, setManageBusy] = useState<'check' | 'delete' | null>(null);
  const [manageError, setManageError] = useState<FriendlyError | null>(null);
  const [manageResult, setManageResult] = useState<ShortLink | null>(null);
  const [deletedCode, setDeletedCode] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((value) => {
      if (!controller.signal.aborted && value) setHealth(value.status);
    });
    return () => controller.abort();
  }, []);

  const target = useMemo(() => checkTargetUrl(url, siteHosts), [url, siteHosts]);
  const aliasProblem = useAlias ? aliasError(alias) : null;
  const manageCode = useMemo(() => parseShortCode(manageInput), [manageInput]);
  const createdUrl = created ? shortUrl(origin, created.shortPath) : '';
  const disabled = health === 'disabled';

  const onCreate = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!target.ok || aliasProblem) return;
    setCreating(true);
    setCreateError(null);
    try {
      const wantedAlias = useAlias ? normalizeAlias(alias) : '';
      const link = await createShortLink({ url: target.url, expiresIn, ...(wantedAlias ? { alias: wantedAlias } : {}) });
      setCreated(link);
      setNow(new Date());
      setSubmitted(false);
    } catch (err) {
      setCreateError(toFriendlyError(err));
    } finally {
      setCreating(false);
    }
  };

  const openManage = (link: CreateShortLinkResponse) => {
    setManageInput(shortUrl(origin, link.shortPath));
    setManageToken(link.ownerToken);
    setManageResult(null);
    setManageError(null);
    setDeletedCode(null);
    setConfirmDelete(false);
    setTab('manage');
  };

  const onCheck = async () => {
    if (!manageCode || manageToken.trim() === '') return;
    setManageBusy('check');
    setManageError(null);
    setDeletedCode(null);
    setConfirmDelete(false);
    try {
      setManageResult(await getShortLink(manageCode, manageToken.trim()));
      setNow(new Date());
    } catch (err) {
      setManageResult(null);
      setManageError(toFriendlyError(err));
    } finally {
      setManageBusy(null);
    }
  };

  const onDelete = async () => {
    if (!manageCode || manageToken.trim() === '') return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setManageBusy('delete');
    setManageError(null);
    try {
      const result = await deleteShortLink(manageCode, manageToken.trim());
      setDeletedCode(result.code);
      setManageResult(null);
      if (created?.code === result.code) setCreated(null);
    } catch (err) {
      setManageError(toFriendlyError(err));
    } finally {
      setManageBusy(null);
      setConfirmDelete(false);
    }
  };

  const reset = () => {
    setTab('create');
    setUrl('');
    setUseAlias(false);
    setAlias('');
    setExpiresIn('never');
    setSubmitted(false);
    setCreateError(null);
    setCreated(null);
    setManageInput('');
    setManageToken('');
    setManageError(null);
    setManageResult(null);
    setDeletedCode(null);
    setConfirmDelete(false);
  };

  const showUrlError = submitted && !target.ok ? target.error : null;

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
        <ServerCog className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">
          Unlike most Rhea tools, links are <strong className="text-foreground">stored on the Rhea server</strong> so that <code>/s/…</code> can open for anyone.{' '}
          <strong className="text-foreground">Visitors first see a preview page</strong> (where the link goes, what the page is, and any warnings) and must click Continue to go there.
          Creating links is access-restricted to prevent spam and phishing. You get a one-time owner token to see previews and clicks or delete a link; the server keeps only its hash.
        </p>
      </div>

      {disabled && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          The URL shortener is turned off on this server (<code>URL_SHORTENER_ENABLED=false</code>).
        </div>
      )}

      <Tabs value={tab} onValueChange={(value) => setTab(value as TabValue)}>
        <TabsList>
          <TabsTrigger value="create">Create</TabsTrigger>
          <TabsTrigger value="manage">Manage a link</TabsTrigger>
        </TabsList>

        <TabsContent value="create" className="mt-4 flex flex-col gap-4">
          <form onSubmit={(event) => void onCreate(event)} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-2">
              <Label htmlFor={ids.url}>Long link</Label>
              <Input
                id={ids.url}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com/a/very/long/path?with=parameters"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                aria-invalid={showUrlError ? true : undefined}
                aria-describedby={showUrlError ? `${ids.url}-error` : undefined}
              />
              {showUrlError && (
                <p id={`${ids.url}-error`} className="text-sm text-destructive">
                  {showUrlError}
                </p>
              )}
            </div>

            <OptionsBar>
              <ToggleOption label="Custom alias" checked={useAlias} onCheckedChange={setUseAlias} hint="Pick the code yourself instead of a random one" />
              <SelectOption label="Expires" value={expiresIn} options={EXPIRY_OPTIONS} onValueChange={setExpiresIn} triggerClassName="w-28" />
            </OptionsBar>

            {useAlias && (
              <div className="flex flex-col gap-2">
                <Label htmlFor={ids.alias}>Alias</Label>
                <div className="flex h-9 items-center rounded-md border bg-transparent text-sm shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
                  <span className="max-w-[45%] truncate border-r px-3 text-muted-foreground" aria-hidden>
                    {origin.replace(/^https?:\/\//, '')}/s/
                  </span>
                  <input
                    id={ids.alias}
                    className="h-full min-w-0 flex-1 bg-transparent px-3 font-mono outline-none placeholder:text-muted-foreground"
                    placeholder="my-launch"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={40}
                    value={alias}
                    onChange={(event) => setAlias(event.target.value)}
                    aria-invalid={aliasProblem ? true : undefined}
                    aria-describedby={`${ids.alias}-hint`}
                  />
                </div>
                <p id={`${ids.alias}-hint`} className={aliasProblem ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
                  {aliasProblem ?? '3–32 letters, digits or hyphens. Case-insensitive.'}
                </p>
              </div>
            )}

            <div>
              <Button type="submit" disabled={creating || disabled}>
                {creating ? <Loader2 className="animate-spin" aria-hidden /> : <Link2 aria-hidden />}
                {creating ? 'Shortening…' : 'Shorten'}
              </Button>
            </div>
          </form>

          {createError && <ErrorAlert error={createError} />}

          {created && (
            <section aria-label="New short link" className="flex flex-col gap-4 rounded-lg border p-4">
              <div className="flex flex-wrap items-center gap-2" role="status">
                <span className="min-w-0 break-all font-mono text-lg font-semibold">{createdUrl}</span>
                <CopyButton value={createdUrl} label="Copy" successMessage="Short link copied" size="sm" />
                <Button asChild size="sm" variant="outline">
                  <a href={createdUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden />
                    Open
                  </a>
                </Button>
              </div>
              <LinkFacts link={created} url={createdUrl} now={now} />

              <div className="flex flex-col gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="flex items-start gap-2 text-sm">
                  <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                  <span>
                    <strong>Save your owner token now; it is shown only once.</strong> You need it to see the counts or delete this link. It cannot be recovered.
                  </span>
                </p>
                <code className="break-all rounded bg-background px-2 py-1.5 font-mono text-sm">{created.ownerToken}</code>
                <div className="flex flex-wrap gap-2">
                  <CopyButton value={created.ownerToken} label="Copy token" successMessage="Owner token copied" size="sm" />
                  <Button size="sm" variant="outline" onClick={() => downloadText(ownerTokenFile(created, createdUrl, created.ownerToken), ownerTokenFileName(created.code))}>
                    <Download aria-hidden />
                    Download token file
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openManage(created)}>
                    Manage this link
                  </Button>
                </div>
              </div>
            </section>
          )}
        </TabsContent>

        <TabsContent value="manage" className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={ids.code}>Short link or code</Label>
              <Input
                id={ids.code}
                autoComplete="off"
                spellCheck={false}
                placeholder={`${origin}/s/abc12345`}
                value={manageInput}
                onChange={(event) => {
                  setManageInput(event.target.value);
                  setConfirmDelete(false);
                }}
                aria-invalid={manageInput.trim() !== '' && !manageCode ? true : undefined}
              />
              {manageInput.trim() !== '' && !manageCode && <p className="text-sm text-destructive">Paste a short link like {origin}/s/abc12345 or just its code.</p>}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={ids.token}>Owner token</Label>
              <Input
                id={ids.token}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={manageToken}
                onChange={(event) => {
                  setManageToken(event.target.value);
                  setConfirmDelete(false);
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!manageCode || manageToken.trim() === '' || manageBusy !== null} onClick={() => void onCheck()}>
              {manageBusy === 'check' ? <Loader2 className="animate-spin" aria-hidden /> : <MousePointerClick aria-hidden />}
              Show stats
            </Button>
            <Button variant="destructive" disabled={!manageCode || manageToken.trim() === '' || manageBusy !== null} onClick={() => void onDelete()}>
              {manageBusy === 'delete' ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
              {confirmDelete ? 'Confirm delete' : 'Delete link'}
            </Button>
            {confirmDelete && (
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            )}
          </div>
          {confirmDelete && <p className="text-sm text-muted-foreground">Deleting is immediate and permanent: the short link stops working for everyone.</p>}

          {manageError && <ErrorAlert error={manageError} />}
          {deletedCode && (
            <p role="status" className="text-sm">
              Deleted <code>/s/{deletedCode}</code>. It now answers “not found”.
            </p>
          )}
          {manageResult && (
            <section aria-label="Link details" className="rounded-lg border p-4">
              <LinkFacts link={manageResult} url={shortUrl(origin, manageResult.shortPath)} now={now} />
            </section>
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
