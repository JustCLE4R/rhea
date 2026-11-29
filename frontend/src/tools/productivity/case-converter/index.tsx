import { FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { SAMPLE_CASE_INPUT, convertAllCases } from './logic';
import { toolMeta } from './meta';

export default function CaseConverterTool() {
  const [input, setInput] = useState('');
  const deferred = useDeferredValue(input);
  const conversions = useMemo(() => convertAllCases(deferred), [deferred]);

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => setInput('')}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setInput(SAMPLE_CASE_INPUT)}
        >
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <CodeTextarea
          label="Source text (single or multi-line)"
          value={input}
          onChange={setInput}
          placeholder="Type variable names, headings, or sentences…"
          minHeightClassName="min-h-36"
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {conversions.map((item) => (
            <div key={item.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-mono text-xs font-semibold">{item.label}</h2>
                  <p className="text-[11px] text-muted-foreground">e.g. {item.example}</p>
                </div>
                <CopyButton
                  value={item.value}
                  variant="ghost"
                  successMessage={`Copied ${item.label}`}
                />
              </div>

              <pre className="min-h-14 overflow-x-auto rounded border bg-muted/30 p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
                {item.value || (
                  <span className="text-muted-foreground">Converted output appears here…</span>
                )}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </ToolPageShell>
  );
}
