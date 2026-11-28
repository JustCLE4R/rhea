import { Link, Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  SAMPLE_URL,
  buildUrl,
  convertUrl,
  parseUrl,
  type UrlDirection,
  type UrlScope,
} from './logic';
import { toolMeta } from './meta';

interface Row {
  id: number;
  key: string;
  value: string;
}

const SCOPE_OPTIONS = [
  { value: 'component', label: 'URI component' },
  { value: 'uri', label: 'Full URL' },
] as const;

export default function UrlCodecTool() {
  const id = useId();
  const [tab, setTab] = useState<'codec' | 'query'>('codec');

  // Encode / decode
  const [text, setText] = useState('');
  const [direction, setDirection] = useState<UrlDirection>('encode');
  const [scope, setScope] = useState<UrlScope>('component');
  const [plusAsSpace, setPlusAsSpace] = useState(false);
  const codec = useMemo(() => convertUrl(text, direction, scope, plusAsSpace), [text, direction, scope, plusAsSpace]);

  // Query editor
  const nextId = useRef(1);
  const [urlInput, setUrlInput] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [base, setBase] = useState('');
  const [hash, setHash] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const rebuilt = useMemo(() => buildUrl({ base, hash, params: rows }), [base, hash, rows]);

  function toRows(params: { key: string; value: string }[]): Row[] {
    return params.map((param) => ({ id: nextId.current++, ...param }));
  }

  function loadUrl(next: string) {
    setUrlInput(next);
    const { parsed, error } = parseUrl(next);
    setParseError(error);
    if (parsed) {
      setBase(parsed.base);
      setHash(parsed.hash);
      setRows(toRows(parsed.params));
    } else if (next.trim() === '') {
      setBase('');
      setHash('');
      setRows([]);
    }
  }

  function updateRow(rowId: number, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
  }

  function reset() {
    setText('');
    setDirection('encode');
    setScope('component');
    setPlusAsSpace(false);
    loadUrl('');
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setTab('query');
            loadUrl(SAMPLE_URL);
          }}
        >
          <Link aria-hidden />
          Load sample URL
        </Button>
      }
    >
      <Tabs value={tab} onValueChange={(value) => setTab(value === 'query' ? 'query' : 'codec')} className="gap-4">
        <TabsList aria-label="Mode">
          <TabsTrigger value="codec">Encode / Decode</TabsTrigger>
          <TabsTrigger value="query">Query parameters</TabsTrigger>
        </TabsList>

        <TabsContent value="codec" className="flex flex-col gap-4">
          <OptionsBar>
            <Tabs value={direction} onValueChange={(value) => setDirection(value === 'decode' ? 'decode' : 'encode')}>
              <TabsList aria-label="Direction">
                <TabsTrigger value="encode">Encode</TabsTrigger>
                <TabsTrigger value="decode">Decode</TabsTrigger>
              </TabsList>
            </Tabs>
            <SelectOption label="Scope" value={scope} options={SCOPE_OPTIONS} onValueChange={setScope} triggerClassName="w-40" />
            <ToggleOption
              label="Treat + as space"
              checked={plusAsSpace}
              onCheckedChange={setPlusAsSpace}
              disabled={direction === 'encode'}
              hint="For application/x-www-form-urlencoded data (HTML forms)"
            />
          </OptionsBar>
          <p className="-mt-2 text-xs text-muted-foreground">
            {scope === 'component'
              ? 'URI component encodes every reserved character (& = ? / #). Use it for a single value.'
              : 'Full URL keeps the URL structure (: / ? # & =) and encodes only unsafe characters.'}
          </p>
          <SplitPane>
            <CodeTextarea
              label={direction === 'encode' ? 'Text' : 'Encoded'}
              value={text}
              onChange={setText}
              placeholder={direction === 'encode' ? 'Text or URL to encode…' : 'Percent-encoded text to decode…'}
              error={codec.error}
            />
            <CodeTextarea label={direction === 'encode' ? 'Encoded' : 'Decoded'} value={codec.output} placeholder="Result appears here" />
          </SplitPane>
        </TabsContent>

        <TabsContent value="query" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-url`}>URL or query string</Label>
            <Input
              id={`${id}-url`}
              value={urlInput}
              onChange={(event) => loadUrl(event.target.value)}
              placeholder="https://example.com/path?a=1&b=2"
              className="font-mono text-sm"
              spellCheck={false}
              aria-invalid={parseError ? true : undefined}
            />
            {parseError && (
              <p role="alert" className="text-sm text-destructive">
                {parseError}
              </p>
            )}
          </div>

          <section aria-label="Query parameters" className="flex flex-col gap-2 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">Parameters ({rows.length})</h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows((current) => [...current, { id: nextId.current++, key: '', value: '' }])}
              >
                <Plus aria-hidden />
                Add parameter
              </Button>
            </div>
            {rows.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No query parameters. Paste a URL or add one.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {rows.map((row, index) => (
                  <li key={row.id} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                    <Input
                      value={row.key}
                      onChange={(event) => updateRow(row.id, { key: event.target.value })}
                      placeholder="key"
                      aria-label={`Parameter ${index + 1} key`}
                      className="h-8 font-mono text-sm"
                      spellCheck={false}
                    />
                    <Input
                      value={row.value}
                      onChange={(event) => updateRow(row.id, { value: event.target.value })}
                      placeholder="value"
                      aria-label={`Parameter ${index + 1} value`}
                      className="h-8 font-mono text-sm"
                      spellCheck={false}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}
                      aria-label={`Remove parameter ${row.key || index + 1}`}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Values are shown decoded and re-encoded when the URL is rebuilt.</p>
          </section>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Rebuilt URL</span>
              <CopyButton value={rebuilt} label="Copy" variant="ghost" />
            </div>
            <code className="block min-h-10 rounded-md border bg-muted/40 px-3 py-2 font-mono text-sm break-all">
              {rebuilt || <span className="text-muted-foreground">The rebuilt URL appears here</span>}
            </code>
          </div>
        </TabsContent>
      </Tabs>
    </ToolPageShell>
  );
}
