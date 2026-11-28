import { CheckCircle2, FileText, XCircle } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { DEFAULT_XML_OPTIONS, SAMPLE_XML, formatXml, formatXmlError, type XmlIndent } from './logic';
import { toolMeta } from './meta';

const INDENT_OPTIONS = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
  { value: 'tab', label: 'Tab' },
] as const;

export default function XmlFormatterTool() {
  const [input, setInput] = useState('');
  const [indent, setIndent] = useState<XmlIndent>(DEFAULT_XML_OPTIONS.indent);
  const [minify, setMinify] = useState(DEFAULT_XML_OPTIONS.minify);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(() => formatXml(deferredInput, { indent, minify }), [deferredInput, indent, minify]);
  const hasInput = deferredInput.trim() !== '';

  function reset() {
    setInput('');
    setIndent(DEFAULT_XML_OPTIONS.indent);
    setMinify(DEFAULT_XML_OPTIONS.minify);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLE_XML)}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption label="Indent" value={indent} options={INDENT_OPTIONS} onValueChange={setIndent} disabled={minify} triggerClassName="w-28" />
          <ToggleOption label="Minify" checked={minify} onCheckedChange={setMinify} />
          {hasInput && (
            <p className="ml-auto flex items-center gap-1.5 text-sm" role="status" aria-live="polite">
              {result.error ? (
                <>
                  <XCircle className="size-4 text-destructive" aria-hidden />
                  <span className="text-destructive">Invalid XML</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                  <span className="text-success">Well-formed XML</span>
                </>
              )}
            </p>
          )}
        </OptionsBar>
        <SplitPane>
          <CodeEditor
            label="XML"
            language="xml"
            value={input}
            onChange={setInput}
            placeholder="Paste XML here, e.g. <note><to>Ada</to></note>"
            error={result.error ? formatXmlError(result.error) : null}
            errorLine={result.error?.line}
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
          <CodeEditor
            label={minify ? 'Minified XML' : 'Formatted XML'}
            language="xml"
            value={result.output}
            readOnly
            placeholder="Formatted XML appears here"
            downloadFileName={minify ? 'document.min.xml' : 'document.xml'}
            downloadMimeType="application/xml"
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
        </SplitPane>
        <p className="text-xs text-muted-foreground">
          Validation checks well-formedness (matching tags, quoting, single root). It does not validate against a DTD or XSD.
        </p>
      </div>
    </ToolPageShell>
  );
}
