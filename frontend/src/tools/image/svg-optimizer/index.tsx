import { Sparkles } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/format';
import {
  DEFAULT_SVG_OPTIMIZE_OPTIONS,
  SAMPLE_RAW_SVG,
  optimizeSvg,
  type SvgOptimizeOptions,
} from './logic';
import { toolMeta } from './meta';

type PrecisionStr = '0' | '1' | '2' | '3' | '4';

const PRECISION_OPTIONS: readonly SelectOptionItem<PrecisionStr>[] = [
  { value: '0', label: '0 (integers)' },
  { value: '1', label: '1 decimal' },
  { value: '2', label: '2 decimals' },
  { value: '3', label: '3 decimals' },
  { value: '4', label: '4 decimals' },
];

export default function SvgOptimizerTool() {
  const urlsRef = useRef<Set<string>>(new Set());

  const [input, setInput] = useState('');
  const [options, setOptions] = useState<SvgOptimizeOptions>(DEFAULT_SVG_OPTIMIZE_OPTIONS);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () => optimizeSvg(deferredInput, options),
    [deferredInput, options],
  );

  useEffect(() => {
    const tracked = urlsRef.current;
    return () => {
      for (const u of tracked) {
        URL.revokeObjectURL(u);
      }
      tracked.clear();
    };
  }, []);

  function syncPreviewBlob(nextInput: string, nextOptions: SvgOptimizeOptions) {
    const computed = optimizeSvg(nextInput, nextOptions);
    if (!computed.output || computed.error) {
      setPreviewBlobUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
          urlsRef.current.delete(prev);
        }
        return null;
      });
      return;
    }

    const blob = new Blob([computed.output], { type: 'image/svg+xml' });
    const nextUrl = URL.createObjectURL(blob);
    urlsRef.current.add(nextUrl);

    setPreviewBlobUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev);
        urlsRef.current.delete(prev);
      }
      return nextUrl;
    });
  }

  function handleInputChange(next: string) {
    setInput(next);
    syncPreviewBlob(next, options);
  }

  function updateOptions(nextOptions: SvgOptimizeOptions) {
    setOptions(nextOptions);
    syncPreviewBlob(input, nextOptions);
  }

  async function handleFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    const text = await file.text();
    setInput(text);
    syncPreviewBlob(text, options);
  }

  function handleLoadSample() {
    setInput(SAMPLE_RAW_SVG);
    syncPreviewBlob(SAMPLE_RAW_SVG, options);
  }

  function handleReset() {
    setInput('');
    setOptions(DEFAULT_SVG_OPTIMIZE_OPTIONS);
    setPreviewBlobUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev);
        urlsRef.current.delete(prev);
      }
      return null;
    });
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={handleLoadSample}>
          <Sparkles aria-hidden />
          Load sample SVG
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/svg+xml,.svg"
          maxSizeBytes={5 * 1024 * 1024}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          label="Drop an .svg file here, or paste SVG markup below"
          hint="Safe local optimization — previewed strictly via isolated Blob URL"
          className="py-6"
        />

        <OptionsBar>
          <ToggleOption
            label="Strip comments & XML prolog"
            checked={options.stripCommentsAndProlog}
            onCheckedChange={(stripCommentsAndProlog) =>
              updateOptions({ ...options, stripCommentsAndProlog })
            }
          />
          <ToggleOption
            label="Strip editor metadata"
            checked={options.stripEditorMetadata}
            onCheckedChange={(stripEditorMetadata) =>
              updateOptions({ ...options, stripEditorMetadata })
            }
          />
          <ToggleOption
            label="Remove empty groups"
            checked={options.removeEmptyGroups}
            onCheckedChange={(removeEmptyGroups) =>
              updateOptions({ ...options, removeEmptyGroups })
            }
          />
          <ToggleOption
            label="Minify whitespace"
            checked={options.minifyWhitespace}
            onCheckedChange={(minifyWhitespace) =>
              updateOptions({ ...options, minifyWhitespace })
            }
          />
          <ToggleOption
            label="Round decimals"
            checked={options.roundNumbers}
            onCheckedChange={(roundNumbers) => updateOptions({ ...options, roundNumbers })}
          />
          <SelectOption
            label="Precision"
            value={String(options.precision) as PrecisionStr}
            disabled={!options.roundNumbers}
            options={PRECISION_OPTIONS}
            onValueChange={(val) =>
              updateOptions({
                ...options,
                precision: Number(val) as 0 | 1 | 2 | 3 | 4,
              })
            }
            triggerClassName="w-32"
          />
        </OptionsBar>

        {/* Byte Reduction Summary + Safe Checkerboard Preview */}
        {result.output && !result.error && (
          <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-4 md:grid-cols-[1fr_18rem] md:items-center">
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Optimization Savings
              </div>
              <div
                role="status"
                className="flex flex-wrap items-center gap-2.5 font-mono text-sm"
              >
                <span>{formatBytes(result.originalBytes)}</span>
                <span className="text-muted-foreground">→</span>
                <span className="font-bold">{formatBytes(result.optimizedBytes)}</span>
                <Badge variant="secondary" className="font-mono text-xs">
                  {result.savedPercent >= 0
                    ? `-${result.savedPercent}% (${formatBytes(Math.max(0, result.savedBytes))} saved)`
                    : `+${Math.abs(result.savedPercent)}%`}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Active scripts and inline event attributes are automatically stripped.
              </p>
            </div>

            {/* Safe Checkerboard Preview strictly via <img src={blobUrl} /> */}
            <div
              className="flex h-36 items-center justify-center overflow-hidden rounded-md border p-3"
              style={{
                backgroundImage:
                  'linear-gradient(45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.22) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.22) 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
              }}
            >
              {previewBlobUrl && (
                <img
                  src={previewBlobUrl}
                  alt="SVG preview"
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
          </div>
        )}

        <SplitPane>
          <CodeEditor
            label="Raw SVG Input"
            language="xml"
            value={input}
            onChange={handleInputChange}
            placeholder="<svg xmlns=&quot;http://www.w3.org/2000/svg&quot; viewBox=&quot;0 0 24 24&quot;>...</svg>"
            error={result.error}
            minHeightClassName="min-h-80"
          />
          <CodeEditor
            label="Optimized SVG Output"
            language="xml"
            value={result.output}
            readOnly
            placeholder="Optimized SVG markup appears here."
            downloadFileName="optimized.svg"
            downloadMimeType="image/svg+xml"
            minHeightClassName="min-h-80"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
