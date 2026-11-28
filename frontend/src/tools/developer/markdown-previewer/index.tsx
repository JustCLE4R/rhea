import { Download, FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadText } from '@/lib/download';
import { formatNumber } from '@/lib/format';
import {
  DEFAULT_RENDER_OPTIONS,
  SAMPLE_MARKDOWN,
  buildHtmlDocument,
  extractTitle,
  getMarkdownStats,
  renderMarkdown,
} from './logic';
import { toolMeta } from './meta';

// Typography for the rendered preview (no typography plugin; scoped descendant styles).
const PROSE = [
  'text-sm leading-relaxed break-words',
  '[&_h1]:mt-4 [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:tracking-tight',
  '[&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:border-b [&_h2]:pb-1 [&_h2]:text-xl [&_h2]:font-semibold',
  '[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold',
  '[&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1',
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2',
  '[&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]',
  '[&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:bg-muted/50 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_td]:border [&_td]:px-2 [&_td]:py-1',
  '[&_hr]:my-6 [&_img]:max-w-full [&_img]:rounded [&_input]:mr-1.5',
].join(' ');

export default function MarkdownPreviewerTool() {
  const [markdown, setMarkdown] = useState('');
  const [breaks, setBreaks] = useState(DEFAULT_RENDER_OPTIONS.breaks);
  const [allowRemoteImages, setAllowRemoteImages] = useState(DEFAULT_RENDER_OPTIONS.allowRemoteImages);
  const [outputTab, setOutputTab] = useState<'preview' | 'html'>('preview');

  const deferred = useDeferredValue(markdown);
  const html = useMemo(() => renderMarkdown(deferred, { breaks, allowRemoteImages }), [deferred, breaks, allowRemoteImages]);
  const stats = useMemo(() => getMarkdownStats(deferred), [deferred]);

  function reset() {
    setMarkdown('');
    setBreaks(DEFAULT_RENDER_OPTIONS.breaks);
    setAllowRemoteImages(DEFAULT_RENDER_OPTIONS.allowRemoteImages);
    setOutputTab('preview');
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setMarkdown(SAMPLE_MARKDOWN)}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <ToggleOption label="Line breaks" checked={breaks} onCheckedChange={setBreaks} hint="Treat single newlines as <br>" />
          <ToggleOption
            label="Load remote images"
            checked={allowRemoteImages}
            onCheckedChange={setAllowRemoteImages}
            hint="Off by default: remote images reveal your IP address to the image host"
          />
          <span className="text-xs text-muted-foreground tabular-nums sm:ml-auto" role="status" aria-live="polite">
            {formatNumber(stats.words)} words · {formatNumber(stats.characters)} characters
            {stats.readingMinutes > 0 && ` · ~${stats.readingMinutes} min read`}
          </span>
        </OptionsBar>
        <SplitPane>
          <CodeEditor
            label="Markdown"
            language="markdown"
            value={markdown}
            onChange={setMarkdown}
            placeholder="# Start writing Markdown…"
            downloadFileName="document.md"
            downloadMimeType="text/markdown"
            minHeightClassName="min-h-[24rem] lg:min-h-[36rem]"
          />
          <div className="flex min-w-0 flex-col gap-2">
            {outputTab === 'preview' ? (
              <>
                <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                  <Tabs
                    value={outputTab}
                    onValueChange={(val) => setOutputTab(val === 'html' ? 'html' : 'preview')}
                  >
                    <TabsList aria-label="Output view" className="h-7">
                      <TabsTrigger value="preview" className="text-xs">
                        Preview
                      </TabsTrigger>
                      <TabsTrigger value="html" className="text-xs">
                        HTML
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <div className="flex items-center gap-1">
                    <CopyButton value={html} label="Copy HTML" variant="ghost" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!html}
                      onClick={() =>
                        downloadText(
                          buildHtmlDocument(html, extractTitle(markdown)),
                          'document.html',
                          'text/html',
                        )
                      }
                    >
                      <Download aria-hidden />
                      Export HTML
                    </Button>
                  </div>
                </div>
                <div
                  className="min-h-[24rem] overflow-auto rounded-md border bg-card px-4 py-2 lg:min-h-[36rem]"
                  aria-label="Rendered Markdown preview"
                >
                  {html ? (
                    // Safe: `html` is sanitized by DOMPurify in renderMarkdown().
                    <div className={PROSE} dangerouslySetInnerHTML={{ __html: html }} />
                  ) : (
                    <p className="py-2 text-sm text-muted-foreground">The preview appears here.</p>
                  )}
                </div>
              </>
            ) : (
              <CodeEditor
                label="Sanitized HTML"
                language="html"
                value={html}
                readOnly
                placeholder="Sanitized HTML output appears here"
                minHeightClassName="min-h-[24rem] lg:min-h-[36rem]"
                actions={
                  <>
                    <Tabs
                      value={outputTab}
                      onValueChange={(val) => setOutputTab(val === 'html' ? 'html' : 'preview')}
                    >
                      <TabsList aria-label="Output view" className="h-7">
                        <TabsTrigger value="preview" className="text-xs">
                          Preview
                        </TabsTrigger>
                        <TabsTrigger value="html" className="text-xs">
                          HTML
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!html}
                      onClick={() =>
                        downloadText(
                          buildHtmlDocument(html, extractTitle(markdown)),
                          'document.html',
                          'text/html',
                        )
                      }
                    >
                      <Download aria-hidden />
                      Export HTML
                    </Button>
                  </>
                }
              />
            )}
          </div>
        </SplitPane>
        <p className="text-xs text-muted-foreground">
          Rendered HTML is sanitized (no scripts, event handlers, or javascript: links). Exported files contain only the sanitized HTML.
        </p>
      </div>
    </ToolPageShell>
  );
}
