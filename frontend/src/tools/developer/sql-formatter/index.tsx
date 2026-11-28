import { FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import {
  DEFAULT_SQL_OPTIONS,
  DIALECT_LABELS,
  SAMPLE_SQL,
  formatSql,
  type KeywordCase,
  type SqlDialect,
  type SqlIndent,
} from './logic';
import { toolMeta } from './meta';

const DIALECT_OPTIONS = (Object.keys(DIALECT_LABELS) as SqlDialect[]).map((value) => ({ value, label: DIALECT_LABELS[value] }));
const CASE_OPTIONS = [
  { value: 'upper', label: 'UPPERCASE' },
  { value: 'lower', label: 'lowercase' },
  { value: 'preserve', label: 'Preserve' },
] as const;
const INDENT_OPTIONS = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
  { value: 'tab', label: 'Tab' },
] as const;

export default function SqlFormatterTool() {
  const [input, setInput] = useState('');
  const [dialect, setDialect] = useState<SqlDialect>(DEFAULT_SQL_OPTIONS.dialect);
  const [keywordCase, setKeywordCase] = useState<KeywordCase>(DEFAULT_SQL_OPTIONS.keywordCase);
  const [indent, setIndent] = useState<SqlIndent>(DEFAULT_SQL_OPTIONS.indent);

  const deferredInput = useDeferredValue(input);
  const result = useMemo(
    () => formatSql(deferredInput, { dialect, keywordCase, indent }),
    [deferredInput, dialect, keywordCase, indent],
  );

  function reset() {
    setInput('');
    setDialect(DEFAULT_SQL_OPTIONS.dialect);
    setKeywordCase(DEFAULT_SQL_OPTIONS.keywordCase);
    setIndent(DEFAULT_SQL_OPTIONS.indent);
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={reset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setInput(SAMPLE_SQL)}>
          <FileText aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <OptionsBar>
          <SelectOption label="Dialect" value={dialect} options={DIALECT_OPTIONS} onValueChange={setDialect} triggerClassName="w-40" />
          <SelectOption label="Keywords" value={keywordCase} options={CASE_OPTIONS} onValueChange={setKeywordCase} />
          <SelectOption label="Indent" value={indent} options={INDENT_OPTIONS} onValueChange={setIndent} triggerClassName="w-28" />
        </OptionsBar>
        <SplitPane>
          <CodeEditor
            label="SQL"
            language="sql"
            sqlDialect={dialect}
            value={input}
            onChange={setInput}
            placeholder="Paste a SQL query, e.g. select * from users where id = 1"
            error={result.error}
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
          <CodeEditor
            label="Formatted SQL"
            language="sql"
            sqlDialect={dialect}
            value={result.output}
            readOnly
            placeholder="Formatted SQL appears here"
            downloadFileName="query.sql"
            downloadMimeType="application/sql"
            minHeightClassName="min-h-[22rem] lg:min-h-[32rem]"
          />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
