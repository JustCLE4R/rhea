import { CheckCircle2, Info, Terminal, XCircle } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import {
  DEFAULT_COMPOSE_OPTIONS,
  SAMPLE_DOCKER_RUN,
  convertDockerRunToCompose,
  type ComposeEnvStyle,
  type ComposeIndent,
} from './logic';
import { toolMeta } from './meta';

const INDENT_OPTIONS: readonly { value: ComposeIndent; label: string }[] = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
];

const ENV_STYLE_OPTIONS: readonly { value: ComposeEnvStyle; label: string }[] = [
  { value: 'map', label: 'Key: value map' },
  { value: 'list', label: '- KEY=value list' },
];

export default function DockerRunToComposeTool() {
  const [input, setInput] = useState('');
  const [indent, setIndent] = useState<ComposeIndent>(DEFAULT_COMPOSE_OPTIONS.indent);
  const [envStyle, setEnvStyle] = useState<ComposeEnvStyle>(DEFAULT_COMPOSE_OPTIONS.envStyle);
  const [includeLegacyVersion, setIncludeLegacyVersion] = useState(
    DEFAULT_COMPOSE_OPTIONS.includeLegacyVersion,
  );

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () =>
      convertDockerRunToCompose(deferredInput, {
        indent,
        envStyle,
        includeLegacyVersion,
      }),
    [deferredInput, indent, envStyle, includeLegacyVersion],
  );

  const hasInput = deferredInput.trim().length > 0;

  function reset() {
    setInput('');
    setIndent(DEFAULT_COMPOSE_OPTIONS.indent);
    setEnvStyle(DEFAULT_COMPOSE_OPTIONS.envStyle);
    setIncludeLegacyVersion(DEFAULT_COMPOSE_OPTIONS.includeLegacyVersion);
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
          onClick={() => setInput(SAMPLE_DOCKER_RUN)}
        >
          <Terminal aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption
            label="Indent"
            value={indent}
            options={INDENT_OPTIONS}
            onValueChange={setIndent}
            triggerClassName="w-28"
          />

          <SelectOption
            label="Environment"
            value={envStyle}
            options={ENV_STYLE_OPTIONS}
            onValueChange={setEnvStyle}
            triggerClassName="w-40"
          />

          <ToggleOption
            label='Legacy version: "3.8"'
            checked={includeLegacyVersion}
            onCheckedChange={setIncludeLegacyVersion}
            hint="Compose v2 omits the top-level version field by default"
          />

          {hasInput && (
            <p
              className="flex items-center gap-1.5 text-sm sm:ml-auto"
              role="status"
              aria-live="polite"
            >
              {result.error ? (
                <>
                  <XCircle className="size-4 text-destructive" aria-hidden />
                  <span className="text-destructive">Cannot parse command</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                  <span className="text-success">
                    Service: <code className="font-mono">{result.serviceName}</code>
                  </span>
                </>
              )}
            </p>
          )}
        </OptionsBar>

        {result.warnings.length > 0 && (
          <section
            aria-label="Conversion notes"
            role="status"
            className="flex flex-col gap-1 rounded-lg border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground"
          >
            {result.warnings.map((warning, idx) => (
              <p key={idx} className="flex items-center gap-2">
                <Info className="size-3.5 shrink-0" aria-hidden />
                {warning}
              </p>
            ))}
          </section>
        )}

        <SplitPane>
          <CodeTextarea
            label="docker run command"
            value={input}
            onChange={setInput}
            placeholder="docker run -d --name my-app -p 8080:80 -v appdata:/data nginx:alpine"
            error={result.error}
            minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
          />
          <CodeEditor
            label="docker-compose.yml"
            language="yaml"
            value={result.output}
            readOnly
            placeholder="Generated Compose YAML appears here"
            downloadFileName="docker-compose.yml"
            downloadMimeType="text/yaml"
            minHeightClassName="min-h-[22rem] lg:min-h-[30rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
