import { Laptop } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { SAMPLE_USER_AGENTS, parseUserAgent } from './logic';
import { toolMeta } from './meta';

function getCurrentBrowserUa(): string {
  return typeof navigator !== 'undefined' ? navigator.userAgent : '';
}

export default function UserAgentParserTool() {
  const [uaInput, setUaInput] = useState(getCurrentBrowserUa);

  const result = useMemo(() => parseUserAgent(uaInput), [uaInput]);
  const data = result.data;

  const jsonOutput = useMemo(
    () => (data ? JSON.stringify(data, null, 2) : ''),
    [data],
  );

  function handleReset() {
    setUaInput(getCurrentBrowserUa());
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
          onClick={() => setUaInput(getCurrentBrowserUa())}
        >
          <Laptop aria-hidden />
          Use my browser
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <CodeTextarea
            label="User-Agent String"
            value={uaInput}
            onChange={setUaInput}
            placeholder="Mozilla/5.0 (Windows NT 10.0; Win64; x64)..."
            error={result.error}
            minHeightClassName="min-h-24"
          />

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Presets:</span>
            {SAMPLE_USER_AGENTS.map((sample) => (
              <Button
                key={sample.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setUaInput(sample.ua)}
                className="h-7 px-2.5 text-xs"
              >
                {sample.label}
              </Button>
            ))}
          </div>
        </div>

        {data && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                {
                  label: 'Browser / Client',
                  primary: data.browser.name,
                  secondary: data.browser.version ? `v${data.browser.version}` : '—',
                },
                {
                  label: 'Rendering Engine',
                  primary: data.engine.name,
                  secondary: data.engine.version ? `v${data.engine.version}` : '—',
                },
                {
                  label: 'Operating System',
                  primary: data.os.name,
                  secondary: data.os.version || '—',
                },
                {
                  label: 'Device Category',
                  primary: data.deviceType,
                  secondary: 'Detected form factor',
                },
                {
                  label: 'CPU Architecture',
                  primary: data.cpuArch,
                  secondary: 'Reported platform token',
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="flex flex-col justify-between gap-1 rounded-lg border bg-card p-4"
                >
                  <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    {card.label}
                  </div>
                  <div className="mt-1 text-base font-bold break-words">{card.primary}</div>
                  <div className="font-mono text-xs text-muted-foreground">{card.secondary}</div>
                </div>
              ))}
            </div>

            <CodeEditor
              label="Parsed User-Agent JSON"
              language="json"
              value={jsonOutput}
              readOnly
              downloadFileName="user-agent.json"
              downloadMimeType="application/json"
              minHeightClassName="min-h-56"
            />
          </>
        )}
      </div>
    </ToolPageShell>
  );
}
