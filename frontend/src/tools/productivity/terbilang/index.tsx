import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  CURRENCY_LABELS,
  DEFAULT_OPTIONS,
  MAX_INPUT_LENGTH,
  MAX_VALUE_LABEL,
  numberToWords,
  type CurrencyId,
  type LetterCase,
  type NumberFormat,
  type TerbilangLanguage,
} from './logic';
import { toolMeta } from './meta';

const CASE_OPTIONS: readonly { value: LetterCase; label: string }[] = [
  { value: 'lower', label: 'lower case' },
  { value: 'title', label: 'Title Case' },
  { value: 'upper', label: 'UPPER CASE' },
];

const FORMAT_OPTIONS: readonly { value: NumberFormat; label: string }[] = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'id', label: 'Indonesian 1.250,50' },
  { value: 'en', label: 'English 1,250.50' },
];

const CURRENCY_OPTIONS = (Object.keys(CURRENCY_LABELS) as CurrencyId[]).map((value) => ({
  value,
  label: CURRENCY_LABELS[value],
}));

export default function TerbilangTool() {
  const ids = useId();
  const [input, setInput] = useState('1250000');
  const [language, setLanguage] = useState<TerbilangLanguage>(DEFAULT_OPTIONS.language);
  const [letterCase, setLetterCase] = useState<LetterCase>(DEFAULT_OPTIONS.letterCase);
  const [format, setFormat] = useState<NumberFormat>(DEFAULT_OPTIONS.format);
  const [currency, setCurrency] = useState<CurrencyId>(DEFAULT_OPTIONS.currency);
  const [customCurrency, setCustomCurrency] = useState('');

  const result = useMemo(
    () => numberToWords(input, { language, letterCase, format, currency, customCurrency }),
    [input, language, letterCase, format, currency, customCurrency],
  );

  function handleReset() {
    setInput('1250000');
    setLanguage(DEFAULT_OPTIONS.language);
    setLetterCase(DEFAULT_OPTIONS.letterCase);
    setFormat(DEFAULT_OPTIONS.format);
    setCurrency(DEFAULT_OPTIONS.currency);
    setCustomCurrency('');
  }

  const words = result.ok ? result.words : '';

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2 rounded-lg border bg-card p-4">
          <Label htmlFor={`${ids}-n`}>Number</Label>
          <Input
            id={`${ids}-n`}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            maxLength={MAX_INPUT_LENGTH}
            value={input}
            aria-invalid={!result.ok && result.error !== null}
            aria-describedby={`${ids}-hint`}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. 1.250.000,50 or 1,250,000.50"
            className="font-mono"
          />
          <p id={`${ids}-hint`} className="text-xs text-muted-foreground">
            Up to {MAX_VALUE_LABEL}. Negatives, decimals and a leading Rp are fine.
          </p>
        </div>

        <OptionsBar>
          <Tabs value={language} onValueChange={(v) => setLanguage(v === 'en' ? 'en' : 'id')}>
            <TabsList aria-label="Language">
              <TabsTrigger value="id">Indonesian</TabsTrigger>
              <TabsTrigger value="en">English</TabsTrigger>
            </TabsList>
          </Tabs>
          <SelectOption
            label="Currency"
            value={currency}
            options={CURRENCY_OPTIONS}
            onValueChange={setCurrency}
            triggerClassName="w-40"
          />
          {currency === 'custom' && (
            <div className="flex items-center gap-2">
              <Label htmlFor={`${ids}-cur`}>Word</Label>
              <Input
                id={`${ids}-cur`}
                className="h-9 w-32"
                maxLength={40}
                value={customCurrency}
                onChange={(e) => setCustomCurrency(e.target.value)}
                placeholder="e.g. poin"
              />
            </div>
          )}
          <SelectOption
            label="Letters"
            value={letterCase}
            options={CASE_OPTIONS}
            onValueChange={setLetterCase}
            triggerClassName="w-36"
          />
          <SelectOption
            label="Number format"
            value={format}
            options={FORMAT_OPTIONS}
            onValueChange={setFormat}
            triggerClassName="w-48"
          />
        </OptionsBar>

        <section aria-label="Result" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">In words</h2>
            <CopyButton value={words} label="Copy" size="sm" disabled={!words} />
          </div>
          {result.ok ? (
            <>
              <p
                aria-live="polite"
                lang={language === 'id' ? 'id' : 'en'}
                className="min-h-8 break-words text-lg leading-snug"
              >
                {words}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {result.parsed.ambiguous && <Badge variant="secondary">Check the reading</Badge>}
                <span>{result.parsed.explanation}</span>
              </div>
            </>
          ) : result.error ? (
            <p role="alert" className="text-sm text-destructive">
              {result.error}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Type a number to see it in words.</p>
          )}
        </section>
      </div>
    </ToolPageShell>
  );
}
