import { ArrowLeftRight } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DEFAULT_BASE64_OPTIONS, convertBase64, type Base64Mode } from './logic';
import { toolMeta } from './meta';

export default function Base64CodecTool() {
  const [mode, setMode] = useState<Base64Mode>('encode');
  const [input, setInput] = useState('');
  const [urlSafe, setUrlSafe] = useState(DEFAULT_BASE64_OPTIONS.urlSafe);
  const [omitPadding, setOmitPadding] = useState(DEFAULT_BASE64_OPTIONS.omitPadding);
  const ids = useId();

  const result = useMemo(
    () => convertBase64(input, mode, { urlSafe, omitPadding }),
    [input, mode, urlSafe, omitPadding],
  );

  const canSwap = result.error === null && result.output.length > 0;

  function swap() {
    if (!canSwap) return;
    setInput(result.output);
    setMode((current) => (current === 'encode' ? 'decode' : 'encode'));
  }

  function reset() {
    setMode('encode');
    setInput('');
    setUrlSafe(DEFAULT_BASE64_OPTIONS.urlSafe);
    setOmitPadding(DEFAULT_BASE64_OPTIONS.omitPadding);
  }

  const isEncode = mode === 'encode';

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3">
          <Tabs value={mode} onValueChange={(value) => setMode(value === 'decode' ? 'decode' : 'encode')}>
            <TabsList aria-label="Conversion direction">
              <TabsTrigger value="encode">Encode</TabsTrigger>
              <TabsTrigger value="decode">Decode</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex items-center gap-2">
            <Switch id={`${ids}-urlsafe`} checked={urlSafe} onCheckedChange={setUrlSafe} disabled={!isEncode} />
            <Label htmlFor={`${ids}-urlsafe`}>URL-safe</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id={`${ids}-padding`}
              checked={omitPadding}
              onCheckedChange={setOmitPadding}
              disabled={!isEncode}
            />
            <Label htmlFor={`${ids}-padding`}>Omit padding</Label>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="sm:ml-auto"
            onClick={swap}
            disabled={!canSwap}
            title="Use the output as the new input and flip the direction"
          >
            <ArrowLeftRight aria-hidden />
            Swap
          </Button>
        </div>
        {!isEncode && (
          <p className="-mt-2 text-xs text-muted-foreground">
            Decoding accepts both standard and URL-safe Base64, with or without padding.
          </p>
        )}

        <SplitPane>
          <CodeTextarea
            label={isEncode ? 'Text' : 'Base64'}
            value={input}
            onChange={setInput}
            placeholder={isEncode ? 'Type or paste text to encode…' : 'Paste Base64 to decode…'}
            error={result.error}
          />
          <CodeTextarea
            label={isEncode ? 'Base64' : 'Text'}
            value={result.output}
            placeholder={isEncode ? 'Base64 output appears here' : 'Decoded text appears here'}
            downloadFileName={isEncode ? 'encoded.txt' : 'decoded.txt'}
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
