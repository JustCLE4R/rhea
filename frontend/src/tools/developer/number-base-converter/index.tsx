import { CircleAlert, Sparkles } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatNumber } from '@/lib/format';
import {
  BASES,
  DEFAULT_BASE_FORMAT_OPTIONS,
  SAMPLE_DECIMAL,
  SAMPLE_PRESETS,
  formatAllBases,
  getBitInfo,
  parseBaseInput,
  type NumberBase,
} from './logic';
import { toolMeta } from './meta';

interface ActiveInput {
  base: NumberBase;
  raw: string;
}

const INITIAL_INPUT: ActiveInput = { base: 'decimal', raw: '' };

export default function NumberBaseConverterTool() {
  const id = useId();
  const [active, setActive] = useState<ActiveInput>(INITIAL_INPUT);
  const [uppercaseHex, setUppercaseHex] = useState(DEFAULT_BASE_FORMAT_OPTIONS.uppercaseHex);
  const [groupDigits, setGroupDigits] = useState(DEFAULT_BASE_FORMAT_OPTIONS.groupDigits);
  const [includePrefix, setIncludePrefix] = useState(DEFAULT_BASE_FORMAT_OPTIONS.includePrefix);

  const parsed = useMemo(() => parseBaseInput(active.raw, active.base), [active]);

  const formatted = useMemo(() => {
    if (parsed.value === null) {
      return { binary: '', octal: '', decimal: '', hex: '' };
    }
    return formatAllBases(parsed.value, { uppercaseHex, groupDigits, includePrefix });
  }, [parsed.value, uppercaseHex, groupDigits, includePrefix]);

  const bitInfo = useMemo(
    () => (parsed.value !== null ? getBitInfo(parsed.value) : null),
    [parsed.value],
  );

  const presetOptions = useMemo(
    () => [
      { value: '__custom__', label: 'Sample values…' },
      ...SAMPLE_PRESETS.map((preset) => ({
        value: preset.decimal,
        label: preset.label,
      })),
    ],
    [],
  );

  const selectedPreset = useMemo(() => {
    if (parsed.value === null) return '__custom__';
    const dec = parsed.value.toString(10);
    return SAMPLE_PRESETS.some((preset) => preset.decimal === dec) ? dec : '__custom__';
  }, [parsed.value]);

  function handleChange(base: NumberBase, raw: string) {
    setActive({ base, raw });
  }

  function reset() {
    setActive(INITIAL_INPUT);
    setUppercaseHex(DEFAULT_BASE_FORMAT_OPTIONS.uppercaseHex);
    setGroupDigits(DEFAULT_BASE_FORMAT_OPTIONS.groupDigits);
    setIncludePrefix(DEFAULT_BASE_FORMAT_OPTIONS.includePrefix);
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
          onClick={() => setActive({ base: 'decimal', raw: SAMPLE_DECIMAL })}
        >
          <Sparkles aria-hidden />
          Load 64-bit sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption
            label="Preset"
            value={selectedPreset}
            options={presetOptions}
            onValueChange={(value) => {
              if (value !== '__custom__') {
                setActive({ base: 'decimal', raw: value });
              }
            }}
            triggerClassName="w-56"
          />

          <ToggleOption
            label="Uppercase hex"
            checked={uppercaseHex}
            onCheckedChange={setUppercaseHex}
          />

          <ToggleOption
            label="Group digits"
            checked={groupDigits}
            onCheckedChange={setGroupDigits}
            hint="Spaces for binary nibbles, commas for decimal, underscores for octal/hex"
          />

          <ToggleOption
            label="Show prefixes (0b / 0o / 0x)"
            checked={includePrefix}
            onCheckedChange={setIncludePrefix}
          />

          {bitInfo && (
            <div
              className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:ml-auto"
              role="status"
              aria-live="polite"
            >
              <span className="tabular-nums">
                {formatNumber(bitInfo.bitLength)} bit{bitInfo.bitLength === 1 ? '' : 's'} (
                {formatNumber(bitInfo.byteLength)} byte{bitInfo.byteLength === 1 ? '' : 's'})
              </span>
              {bitInfo.exceedsSafeInteger && (
                <Badge variant="secondary" className="font-mono text-[11px]">
                  &gt; 53-bit BigInt · exact
                </Badge>
              )}
            </div>
          )}
        </OptionsBar>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {BASES.map((baseDef) => {
            const fieldId = `${id}-${baseDef.id}`;
            const isActive = active.base === baseDef.id;
            const fieldError = isActive ? parsed.error : null;
            // Preserve the user's raw keystrokes in the active input; synchronize all other bases.
            const displayValue = isActive
              ? active.raw
              : parsed.error
                ? ''
                : formatted[baseDef.id];
            const copyValue = parsed.error ? '' : formatted[baseDef.id];

            return (
              <div
                key={baseDef.id}
                className="flex flex-col gap-2 rounded-lg border bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <Label htmlFor={fieldId} className="text-sm font-medium">
                      {baseDef.label}
                    </Label>
                    <span className="text-xs text-muted-foreground">{baseDef.hint}</span>
                  </div>
                  <CopyButton
                    value={copyValue}
                    label="Copy"
                    variant="ghost"
                    aria-label={`Copy ${baseDef.label} value`}
                  />
                </div>

                <Input
                  id={fieldId}
                  value={displayValue}
                  onChange={(event) => handleChange(baseDef.id, event.target.value)}
                  placeholder={baseDef.placeholder}
                  className="font-mono text-sm"
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={fieldError ? true : undefined}
                  aria-describedby={fieldError ? `${fieldId}-error` : undefined}
                />

                {fieldError && (
                  <p
                    id={`${fieldId}-error`}
                    role="alert"
                    className="flex items-center gap-1.5 text-sm text-destructive"
                  >
                    <CircleAlert className="size-4 shrink-0" aria-hidden />
                    {fieldError}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <p className="text-xs text-muted-foreground">
          Type in any field to convert live across all bases. Powered by native{' '}
          <code>BigInt</code>, so 64-bit, 128-bit, and larger integers never lose precision.
        </p>
      </div>
    </ToolPageShell>
  );
}
