import { CheckCircle2, FileIcon, Loader2, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  WEAK_ALGORITHMS,
  computeAll,
  formatDigest,
  matchesExpected,
  textToBytes,
  type HashOutput,
  type OutputEncoding,
} from './logic';
import { toolMeta } from './meta';

const MAX_FILE_BYTES = 256 * 1024 * 1024;

const ENCODING_OPTIONS = [
  { value: 'hex', label: 'Hex' },
  { value: 'base64', label: 'Base64' },
] as const;

interface Source {
  mode: 'text' | 'file';
  text: string;
  file: { name: string; size: number; bytes: Uint8Array<ArrayBuffer> } | null;
  hmac: boolean;
  key: string;
}

const INITIAL_SOURCE: Source = { mode: 'text', text: '', file: null, hmac: false, key: '' };

export default function HashGeneratorTool() {
  const id = useId();
  const [source, setSource] = useState<Source>(INITIAL_SOURCE);
  const [results, setResults] = useState<HashOutput[]>([]);
  const [busy, setBusy] = useState(false);
  const [encoding, setEncoding] = useState<OutputEncoding>('hex');
  const [uppercase, setUppercase] = useState(false);
  const [expected, setExpected] = useState('');
  const requestRef = useRef(0);

  // Hashing is async: recompute from event handlers and drop stale results.
  function recompute(next: Source) {
    setSource(next);
    const request = ++requestRef.current;
    const data = next.mode === 'text' ? textToBytes(next.text) : next.file?.bytes;
    const hasInput = next.mode === 'text' ? next.text !== '' : Boolean(next.file);
    if (!data || !hasInput || (next.hmac && next.key === '')) {
      setResults([]);
      setBusy(false);
      return;
    }
    setBusy(true);
    void computeAll(data, next.hmac ? textToBytes(next.key) : undefined).then((rows) => {
      if (request !== requestRef.current) return;
      setResults(rows);
      setBusy(false);
    });
  }

  async function handleFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    recompute({ ...source, mode: 'file', file: { name: file.name, size: file.size, bytes } });
  }

  function reset() {
    requestRef.current += 1;
    setSource(INITIAL_SOURCE);
    setResults([]);
    setBusy(false);
    setEncoding('hex');
    setUppercase(false);
    setExpected('');
  }

  const anyMatch = expected.trim() !== '' && results.some((row) => row.bytes && matchesExpected(row.bytes, expected));

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div className="flex flex-col gap-4">
        <Tabs
          value={source.mode}
          onValueChange={(value) => recompute({ ...source, mode: value === 'file' ? 'file' : 'text' })}
          className="gap-3"
        >
          <TabsList aria-label="Input source">
            <TabsTrigger value="text">Text</TabsTrigger>
            <TabsTrigger value="file">File</TabsTrigger>
          </TabsList>
          <TabsContent value="text">
            <CodeTextarea
              label="Text (UTF-8)"
              value={source.text}
              onChange={(text) => recompute({ ...source, text })}
              placeholder="Type or paste text to hash…"
              minHeightClassName="min-h-40"
            />
          </TabsContent>
          <TabsContent value="file" className="flex flex-col gap-2">
            {source.file ? (
              <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
                <FileIcon className="size-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-mono text-sm">{source.file.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{formatBytes(source.file.size)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => recompute({ ...source, file: null })}
                  aria-label="Remove file"
                >
                  <X aria-hidden />
                </Button>
              </div>
            ) : (
              <FileDropzone
                onFilesSelected={(files) => void handleFiles(files)}
                maxSizeBytes={MAX_FILE_BYTES}
                label="Drop a file here or click to browse"
                hint="Any file type. It is read locally and never uploaded"
              />
            )}
          </TabsContent>
        </Tabs>

        <OptionsBar>
          <ToggleOption label="HMAC" checked={source.hmac} onCheckedChange={(hmac) => recompute({ ...source, hmac })} />
          {source.hmac && (
            <div className="flex items-center gap-2">
              <Label htmlFor={`${id}-key`} className="text-sm text-muted-foreground">
                Secret key
              </Label>
              <Input
                id={`${id}-key`}
                value={source.key}
                onChange={(event) => recompute({ ...source, key: event.target.value })}
                placeholder="HMAC secret (UTF-8)"
                className="h-8 w-56 font-mono text-sm"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}
          <SelectOption label="Output" value={encoding} options={ENCODING_OPTIONS} onValueChange={setEncoding} triggerClassName="w-28" />
          <ToggleOption label="Uppercase hex" checked={uppercase} onCheckedChange={setUppercase} disabled={encoding !== 'hex'} />
        </OptionsBar>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-expected`}>Compare with expected hash (optional)</Label>
          <Input
            id={`${id}-expected`}
            value={expected}
            onChange={(event) => setExpected(event.target.value)}
            placeholder="Paste a published checksum to verify it"
            className="font-mono text-sm"
            spellCheck={false}
          />
          {expected.trim() !== '' && results.length > 0 && (
            <p role="status" className={cn('text-sm', anyMatch ? 'text-success' : 'text-destructive')}>
              {anyMatch ? '✓ Match found (highlighted below)' : '✗ No algorithm matches the expected value'}
            </p>
          )}
        </div>

        <section aria-label="Hashes" className="flex flex-col divide-y rounded-lg border bg-card">
          {results.length === 0 ? (
            <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted-foreground">
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Computing…
                </>
              ) : source.hmac && source.key === '' ? (
                'Enter a secret key to compute HMACs.'
              ) : (
                'Hashes appear here.'
              )}
            </p>
          ) : (
            results.map((row) => {
              const value = row.bytes ? formatDigest(row.bytes, encoding, uppercase) : '';
              const isMatch = Boolean(row.bytes && expected.trim() && matchesExpected(row.bytes, expected));
              return (
                <div key={row.algorithm} className={cn('flex items-center gap-3 px-4 py-2.5', isMatch && 'bg-success/10')}>
                  <div className="flex w-28 shrink-0 flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      {source.hmac && row.algorithm !== 'CRC32' ? `HMAC-${row.algorithm}` : row.algorithm}
                    </span>
                    {WEAK_ALGORITHMS.has(row.algorithm) && (
                      <Badge variant="outline" className="w-fit border-warning/30 bg-warning/10 text-[10px] text-warning">
                        not for security
                      </Badge>
                    )}
                  </div>
                  {row.error ? (
                    <span className="flex-1 text-sm text-muted-foreground">{row.error}</span>
                  ) : (
                    <code className="min-w-0 flex-1 font-mono text-xs break-all select-all">{value}</code>
                  )}
                  {isMatch && <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="Matches expected hash" />}
                  <CopyButton value={value} variant="ghost" successMessage={`${row.algorithm} copied`} />
                </div>
              );
            })
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
