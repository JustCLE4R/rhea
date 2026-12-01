import { ShieldCheck } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { countByType, detectPii, PII_TYPES, type PiiType, redact, type RedactionMode, SAMPLE_TEXT, segment } from './logic';
import { toolMeta } from './meta';

const MODES: readonly { value: RedactionMode; label: string }[] = [
  { value: 'label', label: 'Replace with [TYPE]' },
  { value: 'mask', label: 'Mask all characters' },
  { value: 'partial', label: 'Partial (keep last 4)' },
];

const TYPE_COLORS: Record<PiiType, string> = {
  email: 'bg-sky-200/70 dark:bg-sky-500/30',
  phone: 'bg-emerald-200/70 dark:bg-emerald-500/30',
  card: 'bg-rose-200/80 dark:bg-rose-500/35',
  iban: 'bg-amber-200/80 dark:bg-amber-500/30',
  ssn: 'bg-violet-200/80 dark:bg-violet-500/30',
  nik: 'bg-violet-200/80 dark:bg-violet-500/30',
  nino: 'bg-violet-200/80 dark:bg-violet-500/30',
  ipv4: 'bg-slate-300/70 dark:bg-slate-500/40',
  ipv6: 'bg-slate-300/70 dark:bg-slate-500/40',
};

const ALL_TYPES = new Set(PII_TYPES.map((t) => t.value));

export default function PiiDetectorTool() {
  const [text, setText] = useState('');
  const [enabled, setEnabled] = useState<Set<PiiType>>(() => new Set(ALL_TYPES));
  const [mode, setMode] = useState<RedactionMode>('label');
  const deferred = useDeferredValue(text);
  const matches = useMemo(() => detectPii(deferred, enabled), [deferred, enabled]);
  const counts = useMemo(() => countByType(matches), [matches]);
  const redacted = useMemo(() => redact(deferred, matches, mode), [deferred, matches, mode]);
  const segments = useMemo(() => segment(deferred, matches), [deferred, matches]);

  const toggle = (type: PiiType) =>
    setEnabled((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => {
        setText('');
        setEnabled(new Set(ALL_TYPES));
        setMode('label');
      }}
      actions={
        <Button variant="outline" size="sm" onClick={() => setText(SAMPLE_TEXT)}>
          Load sample
        </Button>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Detect</legend>
        <div className="flex flex-wrap gap-2">
          {PII_TYPES.map((type) => (
            <button
              key={type.value}
              type="button"
              aria-pressed={enabled.has(type.value)}
              onClick={() => toggle(type.value)}
              className={cn(
                'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                enabled.has(type.value) ? 'border-primary bg-primary/10' : 'text-muted-foreground hover:bg-accent',
              )}
            >
              <span className={cn('size-2.5 rounded-full', TYPE_COLORS[type.value])} aria-hidden />
              {type.label}
              {counts[type.value] ? <span className="font-semibold tabular-nums">{counts[type.value]}</span> : null}
            </button>
          ))}
        </div>
      </fieldset>

      <SplitPane className="items-start">
        <CodeTextarea
          label="Text to check"
          value={text}
          onChange={setText}
          placeholder="Paste logs, support tickets, exports or documents. Detection runs locally; nothing is uploaded."
          minHeightClassName="min-h-64"
        />
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Highlighted</span>
            <span role="status" className="text-xs text-muted-foreground">
              {deferred.trim() === '' ? '' : matches.length === 0 ? 'No personal data detected' : `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`}
            </span>
          </div>
          <div className="min-h-64 max-h-[28rem] overflow-auto rounded-md border bg-card p-3 font-mono text-xs leading-6 whitespace-pre-wrap break-words">
            {deferred.trim() === '' ? (
              <span className="text-muted-foreground">Matches are highlighted here.</span>
            ) : (
              segments.map((s, i) =>
                s.match ? (
                  <mark key={i} className={cn('rounded px-0.5 text-foreground', TYPE_COLORS[s.match.type])} title={PII_TYPES.find((t) => t.value === s.match?.type)?.label}>
                    {s.text}
                  </mark>
                ) : (
                  <span key={i}>{s.text}</span>
                ),
              )
            )}
          </div>
        </div>
      </SplitPane>

      <div className="flex flex-col gap-2">
        <SelectOption label="Redaction" value={mode} options={MODES} onValueChange={setMode} triggerClassName="w-56" />
        <CodeTextarea label="Redacted text" value={redacted} placeholder="Redacted output appears here." downloadFileName="redacted.txt" minHeightClassName="min-h-40" />
      </div>

      <p className="flex gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0" aria-hidden />
        Everything runs in your browser and nothing is stored. Card numbers are confirmed with the Luhn checksum and IBANs with mod-97, but automatic detection can
        miss unusual formats (names and addresses are not detected) — review the result before sharing.
      </p>
    </ToolPageShell>
  );
}
