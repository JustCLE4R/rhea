import { Search, X } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  HTTP_STATUS_CODES,
  MIME_REGISTRY_COUNTS,
  filterHttpStatuses,
  filterMimeTypes,
  getCachedMimeTypes,
  loadMimeTypes,
  type HttpStatusCategory,
  type HttpStatusScope,
  type MimeGroupFilter,
  type MimeScopeFilter,
  type MimeTypeEntry,
} from './logic';
import { toolMeta } from './meta';

const MIME_PAGE_SIZE = 100;

const HTTP_CATEGORIES: readonly { value: HttpStatusCategory; label: string }[] = [
  { value: 'all', label: 'All Classes' },
  { value: '1xx', label: '1xx Informational' },
  { value: '2xx', label: '2xx Success' },
  { value: '3xx', label: '3xx Redirection' },
  { value: '4xx', label: '4xx Client Error' },
  { value: '5xx', label: '5xx Server Error' },
];

const HTTP_SCOPES: readonly { value: HttpStatusScope; label: string }[] = [
  { value: 'all', label: `All (${formatNumber(HTTP_STATUS_CODES.length)})` },
  {
    value: 'official',
    label: `IANA Official (${formatNumber(HTTP_STATUS_CODES.filter((c) => c.official).length)})`,
  },
  {
    value: 'unofficial',
    label: `Vendor / Unofficial (${formatNumber(HTTP_STATUS_CODES.filter((c) => !c.official).length)})`,
  },
];

const MIME_GROUPS: readonly { value: MimeGroupFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'application', label: 'application/*' },
  { value: 'text', label: 'text/*' },
  { value: 'image', label: 'image/*' },
  { value: 'audio', label: 'audio/*' },
  { value: 'video', label: 'video/*' },
  { value: 'font', label: 'font/*' },
  { value: 'model', label: 'model/*' },
  { value: 'message', label: 'message/*' },
  { value: 'multipart', label: 'multipart/*' },
  { value: 'haptics', label: 'haptics/*' },
  { value: 'other', label: 'other' },
];

const MIME_SCOPES: readonly { value: MimeScopeFilter; label: string }[] = [
  { value: 'all', label: `All (${formatNumber(MIME_REGISTRY_COUNTS.total)})` },
  { value: 'official', label: `IANA Official (${formatNumber(MIME_REGISTRY_COUNTS.official)})` },
  {
    value: 'unofficial',
    label: `De-facto / Server (${formatNumber(MIME_REGISTRY_COUNTS.unofficial)})`,
  },
];

function statusBadgeStyle(category: Exclude<HttpStatusCategory, 'all'>): string {
  switch (category) {
    case '1xx':
      return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300';
    case '2xx':
      return 'border-success/30 bg-success/10 text-success';
    case '3xx':
      return 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300';
    case '4xx':
      return 'border-warning/30 bg-warning/10 text-warning';
    case '5xx':
      return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
}

function SearchField({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  return (
    <div className="flex h-9 w-full items-center gap-2 rounded-md border border-input bg-transparent px-3 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
      <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        className="h-full w-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
      />
      {value.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => onChange('')}
          aria-label={`Clear ${label.toLowerCase()}`}
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}

export default function HttpMimeReferenceTool() {
  const httpSearchId = useId();
  const mimeSearchId = useId();

  const [tab, setTab] = useState<'http' | 'mime'>('http');
  const [httpQuery, setHttpQuery] = useState('');
  const [httpCategory, setHttpCategory] = useState<HttpStatusCategory>('all');
  const [httpScope, setHttpScope] = useState<HttpStatusScope>('all');

  const [mimeEntries, setMimeEntries] = useState<readonly MimeTypeEntry[] | null>(() =>
    getCachedMimeTypes(),
  );
  const [mimeLoadError, setMimeLoadError] = useState<string | null>(null);
  const [mimeQuery, setMimeQuery] = useState('');
  const deferredMimeQuery = useDeferredValue(mimeQuery);
  const [mimeGroup, setMimeGroup] = useState<MimeGroupFilter>('all');
  const [mimeScope, setMimeScope] = useState<MimeScopeFilter>('all');
  const [onlyWithExtensions, setOnlyWithExtensions] = useState(false);
  const [mimeVisibleCount, setMimeVisibleCount] = useState(MIME_PAGE_SIZE);

  function ensureMimeLoaded() {
    if (mimeEntries !== null) return;
    setMimeLoadError(null);
    void loadMimeTypes()
      .then((loaded) => setMimeEntries(loaded))
      .catch(() => setMimeLoadError('Unable to load the MIME registry dataset.'));
  }

  const statuses = useMemo(
    () => filterHttpStatuses(httpQuery, httpCategory, httpScope),
    [httpQuery, httpCategory, httpScope],
  );

  const mimes = useMemo(
    () =>
      mimeEntries
        ? filterMimeTypes(mimeEntries, deferredMimeQuery, {
            group: mimeGroup,
            scope: mimeScope,
            onlyWithExtensions,
          })
        : [],
    [mimeEntries, deferredMimeQuery, mimeGroup, mimeScope, onlyWithExtensions],
  );

  const visibleMimes = useMemo(() => mimes.slice(0, mimeVisibleCount), [mimes, mimeVisibleCount]);
  const remainingMimeCount = mimes.length - visibleMimes.length;

  function handleReset() {
    setHttpQuery('');
    setHttpCategory('all');
    setHttpScope('all');
    setMimeQuery('');
    setMimeGroup('all');
    setMimeScope('all');
    setOnlyWithExtensions(false);
    setMimeVisibleCount(MIME_PAGE_SIZE);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === 'http' || v === 'mime') {
            setTab(v);
            if (v === 'mime') ensureMimeLoaded();
          }
        }}
        className="flex flex-col gap-6"
      >
        <TabsList>
          <TabsTrigger value="http">
            HTTP Status Codes ({formatNumber(HTTP_STATUS_CODES.length)})
          </TabsTrigger>
          <TabsTrigger
            value="mime"
            onPointerEnter={ensureMimeLoaded}
            onFocus={ensureMimeLoaded}
          >
            MIME Types ({formatNumber(MIME_REGISTRY_COUNTS.total)})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: HTTP STATUS CODES */}
        <TabsContent value="http" className="mt-0 flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <SearchField
              id={httpSearchId}
              label="Search HTTP status codes"
              value={httpQuery}
              onChange={setHttpQuery}
              placeholder="Search by code (404, 499, 522), phrase, RFC, vendor (Cloudflare, Nginx, AWS, WebDAV)…"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Filter by HTTP status class"
              >
                {HTTP_CATEGORIES.map((cat) => (
                  <Button
                    key={cat.value}
                    type="button"
                    size="sm"
                    variant={httpCategory === cat.value ? 'default' : 'outline'}
                    aria-pressed={httpCategory === cat.value}
                    onClick={() => setHttpCategory(cat.value)}
                    className="h-8 text-xs"
                  >
                    {cat.label}
                  </Button>
                ))}
              </div>

              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Filter by specification scope"
              >
                {HTTP_SCOPES.map((sc) => (
                  <Button
                    key={sc.value}
                    type="button"
                    size="sm"
                    variant={httpScope === sc.value ? 'secondary' : 'ghost'}
                    aria-pressed={httpScope === sc.value}
                    onClick={() => setHttpScope(sc.value)}
                    className="h-8 text-xs"
                  >
                    {sc.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="text-xs text-muted-foreground" role="status">
            Showing {formatNumber(statuses.length)} of {formatNumber(HTTP_STATUS_CODES.length)}{' '}
            status {statuses.length === 1 ? 'code' : 'codes'}
          </div>

          {statuses.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {statuses.map((entry) => (
                <div
                  key={entry.code}
                  className="flex flex-col gap-3 rounded-lg border bg-card p-4"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            'font-mono text-xs font-bold',
                            statusBadgeStyle(entry.category),
                          )}
                        >
                          {entry.code}
                        </Badge>
                        <h3 className="text-sm font-semibold">{entry.phrase}</h3>
                        <Badge
                          variant={entry.official ? 'secondary' : 'outline'}
                          className="text-[11px] font-normal text-muted-foreground"
                        >
                          {entry.official ? entry.source : `${entry.source} · Unofficial`}
                        </Badge>
                      </div>
                      <CopyButton
                        value={`${entry.code} ${entry.phrase}`}
                        variant="ghost"
                        successMessage={`Copied "${entry.code} ${entry.phrase}"`}
                      />
                    </div>
                    <p className="text-xs leading-relaxed text-foreground">{entry.meaning}</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      <span className="font-medium text-foreground">Typical causes:</span>{' '}
                      {entry.typicalCauses}
                    </p>
                  </div>

                  <div className="mt-auto flex flex-col gap-3">
                    <Separator />
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="secondary" className="text-[11px]">
                        {entry.cacheable ? 'Cacheable' : 'Not cacheable by default'}
                      </Badge>
                      <span aria-hidden>·</span>
                      <span>{entry.retryNote}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              No HTTP status codes match "{httpQuery}".
            </div>
          )}
        </TabsContent>

        {/* TAB 2: MIME TYPES */}
        <TabsContent value="mime" className="mt-0 flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <SearchField
              id={mimeSearchId}
              label="Search MIME types or file extensions"
              value={mimeQuery}
              onChange={(next) => {
                setMimeQuery(next);
                setMimeVisibleCount(MIME_PAGE_SIZE);
              }}
              placeholder="Search by extension (.webp, .wasm, .glb, pdf), MIME type (application/json), RFC, or vendor (3GPP, W3C)…"
            />

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by MIME group">
              {MIME_GROUPS.map((grp) => (
                <Button
                  key={grp.value}
                  type="button"
                  size="sm"
                  variant={mimeGroup === grp.value ? 'default' : 'outline'}
                  aria-pressed={mimeGroup === grp.value}
                  onClick={() => {
                    setMimeGroup(grp.value);
                    setMimeVisibleCount(MIME_PAGE_SIZE);
                  }}
                  className="h-8 font-mono text-xs"
                >
                  {grp.label}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Filter by MIME registration scope"
              >
                {MIME_SCOPES.map((sc) => (
                  <Button
                    key={sc.value}
                    type="button"
                    size="sm"
                    variant={mimeScope === sc.value ? 'secondary' : 'ghost'}
                    aria-pressed={mimeScope === sc.value}
                    onClick={() => {
                      setMimeScope(sc.value);
                      setMimeVisibleCount(MIME_PAGE_SIZE);
                    }}
                    className="h-8 text-xs"
                  >
                    {sc.label}
                  </Button>
                ))}
              </div>

              <Button
                type="button"
                size="sm"
                variant={onlyWithExtensions ? 'default' : 'outline'}
                aria-pressed={onlyWithExtensions}
                onClick={() => {
                  setOnlyWithExtensions((prev) => !prev);
                  setMimeVisibleCount(MIME_PAGE_SIZE);
                }}
                className="h-8 text-xs"
              >
                Has file extensions ({formatNumber(MIME_REGISTRY_COUNTS.withExtensions)})
              </Button>
            </div>
          </div>

          {mimeLoadError ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
            >
              {mimeLoadError}
            </div>
          ) : mimeEntries === null ? (
            <div
              role="status"
              className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground"
            >
              Loading {formatNumber(MIME_REGISTRY_COUNTS.total)} MIME types…
            </div>
          ) : (
            <>
              <div className="text-xs text-muted-foreground" role="status">
                {mimes.length > visibleMimes.length
                  ? `Showing 1–${formatNumber(visibleMimes.length)} of ${formatNumber(mimes.length)} matching MIME types (${formatNumber(mimeEntries.length)} total)`
                  : `Showing ${formatNumber(mimes.length)} of ${formatNumber(mimeEntries.length)} MIME ${mimes.length === 1 ? 'type' : 'types'}`}
              </div>

              {visibleMimes.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {visibleMimes.map((item) => (
                      <div
                        key={item.mime}
                        className="flex flex-col gap-3 rounded-lg border bg-card p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="font-mono text-sm font-semibold break-all">
                                {item.mime}
                              </code>
                              <Badge
                                variant={item.official ? 'secondary' : 'outline'}
                                className="text-[11px] font-normal text-muted-foreground"
                              >
                                {item.official ? item.source : `${item.source} · Unofficial`}
                              </Badge>
                              {item.deprecated && (
                                <Badge
                                  variant="outline"
                                  className="border-warning/30 bg-warning/10 text-[11px] text-warning"
                                >
                                  Deprecated
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {item.description}
                            </p>
                            {item.deprecated && (
                              <p className="text-xs leading-relaxed text-warning">
                                IANA note: {item.deprecated}
                              </p>
                            )}
                          </div>
                          <CopyButton
                            value={item.mime}
                            variant="ghost"
                            successMessage={`Copied ${item.mime}`}
                          />
                        </div>

                        <div className="mt-auto flex flex-col gap-3">
                          <Separator />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {item.group}
                            </Badge>
                            {item.charset && (
                              <Badge variant="outline" className="font-mono text-[11px]">
                                {item.charset}
                              </Badge>
                            )}
                            {item.compressible && (
                              <Badge
                                variant="outline"
                                className="text-[11px] text-muted-foreground"
                              >
                                Compressible
                              </Badge>
                            )}
                            {item.extensions.length > 0 ? (
                              item.extensions.map((ext) => (
                                <Badge key={ext} variant="secondary" className="font-mono text-xs">
                                  {ext}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                No standard file extension
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {remainingMimeCount > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setMimeVisibleCount((c) => c + MIME_PAGE_SIZE)}
                      >
                        Show {formatNumber(Math.min(MIME_PAGE_SIZE, remainingMimeCount))} more (
                        {formatNumber(remainingMimeCount)} remaining)
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
                  No MIME types match "{mimeQuery}".
                </div>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
