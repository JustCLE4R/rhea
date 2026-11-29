import { FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import {
  DEFAULT_CLEANER_OPTIONS,
  SAMPLE_DIRTY_TEXT,
  cleanText,
  type TextCleanerOptions,
} from './logic';
import { toolMeta } from './meta';

export default function TextCleanerTool() {
  const [input, setInput] = useState('');
  const [opts, setOpts] = useState<TextCleanerOptions>(DEFAULT_CLEANER_OPTIONS);

  const deferred = useDeferredValue(input);
  const result = useMemo(() => cleanText(deferred, opts), [deferred, opts]);

  function updateOpt<K extends keyof TextCleanerOptions>(key: K, value: boolean) {
    setOpts((prev) => ({ ...prev, [key]: value }));
  }

  function handleReset() {
    setInput('');
    setOpts(DEFAULT_CLEANER_OPTIONS);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setInput(SAMPLE_DIRTY_TEXT);
            setOpts((prev) => ({ ...prev, stripHtmlTags: true }));
          }}
        >
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <ToggleOption
            label="Trim lines"
            checked={opts.trimLines}
            onCheckedChange={(v) => updateOpt('trimLines', v)}
          />
          <ToggleOption
            label="Collapse spaces"
            checked={opts.collapseSpaces}
            onCheckedChange={(v) => updateOpt('collapseSpaces', v)}
          />
          <ToggleOption
            label="Remove blank lines"
            checked={opts.removeBlankLines}
            onCheckedChange={(v) => updateOpt('removeBlankLines', v)}
          />
          <ToggleOption
            label="Strip HTML tags"
            checked={opts.stripHtmlTags}
            onCheckedChange={(v) => updateOpt('stripHtmlTags', v)}
          />
          <ToggleOption
            label="Remove accents"
            checked={opts.removeAccents}
            onCheckedChange={(v) => updateOpt('removeAccents', v)}
          />
          <ToggleOption
            label="Strip non-ASCII"
            checked={opts.stripNonAscii}
            onCheckedChange={(v) => updateOpt('stripNonAscii', v)}
          />

          {deferred.length > 0 && (
            <Badge variant="secondary" className="sm:ml-auto" role="status">
              Removed {formatNumber(result.charsRemoved)} chars ·{' '}
              {formatNumber(result.linesRemoved)} lines
            </Badge>
          )}
        </OptionsBar>

        <SplitPane>
          <CodeTextarea
            label="Original text"
            value={input}
            onChange={setInput}
            placeholder="Paste messy text, HTML snippets, or OCR output here…"
            minHeightClassName="min-h-[22rem] lg:min-h-[28rem]"
          />
          <CodeTextarea
            label="Cleaned output"
            value={result.output}
            placeholder="Cleaned text appears here"
            downloadFileName="cleaned.txt"
            minHeightClassName="min-h-[22rem] lg:min-h-[28rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
