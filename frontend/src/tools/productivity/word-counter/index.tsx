import { FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { formatBytes, formatNumber } from '@/lib/format';
import {
  DEFAULT_WORD_COUNTER_OPTIONS,
  READING_WPM,
  SAMPLE_TEXT,
  SPEAKING_WPM,
  analyzeText,
  formatDurationSeconds,
} from './logic';
import { toolMeta } from './meta';

export default function WordCounterTool() {
  const [input, setInput] = useState('');
  const [filterStopWords, setFilterStopWords] = useState(
    DEFAULT_WORD_COUNTER_OPTIONS.filterStopWords,
  );

  const deferredInput = useDeferredValue(input);
  const stats = useMemo(
    () => analyzeText(deferredInput, { filterStopWords }),
    [deferredInput, filterStopWords],
  );

  function handleReset() {
    setInput('');
    setFilterStopWords(DEFAULT_WORD_COUNTER_OPTIONS.filterStopWords);
  }

  const metricCards = [
    { label: 'Words', value: formatNumber(stats.words) },
    { label: 'Characters', value: formatNumber(stats.charsWithSpaces) },
    { label: 'No spaces', value: formatNumber(stats.charsWithoutSpaces) },
    { label: 'Sentences', value: formatNumber(stats.sentences) },
    { label: 'Paragraphs', value: formatNumber(stats.paragraphs) },
    { label: 'Lines', value: formatNumber(stats.lines) },
    {
      label: `Reading (~${READING_WPM} wpm)`,
      value: formatDurationSeconds(stats.readingTimeSeconds),
    },
    {
      label: `Speaking (~${SPEAKING_WPM} wpm)`,
      value: formatDurationSeconds(stats.speakingTimeSeconds),
    },
    { label: 'UTF-8 size', value: formatBytes(stats.bytes) },
  ];

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLE_TEXT)}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div
          role="status"
          aria-live="polite"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
        >
          {metricCards.map((item) => (
            <div key={item.label} className="rounded-lg border bg-card px-3.5 py-3">
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums">{item.value}</p>
            </div>
          ))}
        </div>

        <CodeTextarea
          label="Text input"
          value={input}
          onChange={setInput}
          placeholder="Type or paste articles, essays, scripts, or social posts…"
          downloadFileName="text.txt"
          minHeightClassName="min-h-64"
        />

        <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <OptionsBar className="justify-between border-0 p-0">
            <div>
              <h2 className="text-sm font-semibold">Top Keyword Frequency</h2>
              <p className="text-xs text-muted-foreground">
                Most frequent words and their percentage of total word count
              </p>
            </div>
            <ToggleOption
              label="Filter common stop words"
              checked={filterStopWords}
              onCheckedChange={setFilterStopWords}
            />
          </OptionsBar>

          {stats.topKeywords.length > 0 ? (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Keyword</th>
                    <th className="px-3 py-2 text-right font-medium">Count</th>
                    <th className="px-3 py-2 text-right font-medium">Density</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono text-xs">
                  {stats.topKeywords.map((kw) => (
                    <tr key={kw.word}>
                      <td className="px-3 py-2 font-medium">{kw.word}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatNumber(kw.count)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{kw.densityPercent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {stats.words === 0
                ? 'Keyword breakdown appears here once you enter text.'
                : 'No non-stopword keywords found.'}
            </p>
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
