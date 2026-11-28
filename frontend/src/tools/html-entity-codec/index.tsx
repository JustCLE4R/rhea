import { ArrowLeftRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DEFAULT_ENCODE_OPTIONS, NAMED_ENTITY_COUNT, convertEntities, type EntityDirection } from './logic';
import { toolMeta } from './meta';

export default function HtmlEntityCodecTool() {
  const [direction, setDirection] = useState<EntityDirection>('encode');
  const [input, setInput] = useState('');
  const [encodeNonAscii, setEncodeNonAscii] = useState(DEFAULT_ENCODE_OPTIONS.encodeNonAscii);
  const [useNamed, setUseNamed] = useState(DEFAULT_ENCODE_OPTIONS.useNamed);

  const result = useMemo(
    () => convertEntities(input, direction, { encodeNonAscii, useNamed }),
    [input, direction, encodeNonAscii, useNamed],
  );
  const isEncode = direction === 'encode';

  function swap() {
    setInput(result.output);
    setDirection(isEncode ? 'decode' : 'encode');
  }

  function reset() {
    setDirection('encode');
    setInput('');
    setEncodeNonAscii(DEFAULT_ENCODE_OPTIONS.encodeNonAscii);
    setUseNamed(DEFAULT_ENCODE_OPTIONS.useNamed);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <Tabs value={direction} onValueChange={(value) => setDirection(value === 'decode' ? 'decode' : 'encode')}>
            <TabsList aria-label="Direction">
              <TabsTrigger value="encode">Encode</TabsTrigger>
              <TabsTrigger value="decode">Decode</TabsTrigger>
            </TabsList>
          </Tabs>
          <ToggleOption label="Encode non-ASCII" checked={encodeNonAscii} onCheckedChange={setEncodeNonAscii} disabled={!isEncode} />
          <ToggleOption
            label="Prefer named entities"
            checked={useNamed}
            onCheckedChange={setUseNamed}
            disabled={!isEncode || !encodeNonAscii}
            hint="e.g. &copy; instead of &#xA9;"
          />
          <Button type="button" variant="outline" size="sm" className="sm:ml-auto" onClick={swap} disabled={!result.output}>
            <ArrowLeftRight aria-hidden />
            Swap
          </Button>
        </OptionsBar>
        <p className="-mt-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          {isEncode
            ? `Always escapes & < > " '. ${result.count} entit${result.count === 1 ? 'y' : 'ies'} created.`
            : `Decodes ${NAMED_ENTITY_COUNT} named entities plus all decimal/hex references. ${result.count} decoded.`}
          {result.unknown.length > 0 && ` Unknown, left unchanged: ${result.unknown.slice(0, 5).join(' ')}${result.unknown.length > 5 ? ' …' : ''}`}
        </p>
        <SplitPane>
          {isEncode ? (
            <>
              <CodeEditor
                label="Text / HTML"
                language="html"
                value={input}
                onChange={setInput}
                placeholder="Text or HTML to escape, e.g. <b>Tom & Jerry</b>"
              />
              <CodeTextarea
                label="Escaped HTML entities"
                value={result.output}
                placeholder="Result appears here"
              />
            </>
          ) : (
            <>
              <CodeTextarea
                label="HTML with entities"
                value={input}
                onChange={setInput}
                placeholder="HTML to decode, e.g. &lt;b&gt;&amp;copy;"
              />
              <CodeEditor
                label="Decoded HTML"
                language="html"
                value={result.output}
                readOnly
                placeholder="Decoded HTML appears here"
              />
            </>
          )}
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
