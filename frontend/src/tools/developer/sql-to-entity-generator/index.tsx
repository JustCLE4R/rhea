import { useDeferredValue, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { DEFAULT_OPTIONS, generate, type GeneratorOptions, SAMPLE_DDL, type Target, TARGETS } from './logic';
import { toolMeta } from './meta';

export default function SqlToEntityGeneratorTool() {
  const [ddl, setDdl] = useState('');
  const [target, setTarget] = useState<Target>('typescript');
  const [options, setOptions] = useState<GeneratorOptions>(DEFAULT_OPTIONS);
  const deferred = useDeferredValue(ddl);
  const result = useMemo(() => generate(deferred, target, options), [deferred, target, options]);
  const targetInfo = TARGETS.find((t) => t.value === target) ?? TARGETS[0];
  const supportsDates = target === 'typescript' || target === 'zod';
  const supportsRelations = target === 'prisma' || target === 'typeorm' || target === 'java' || target === 'csharp';

  const firstError = result.errors[0];
  const errorText = firstError ? `Line ${firstError.line}: ${firstError.message}${result.errors.length > 1 ? ` (+${result.errors.length - 1} more)` : ''}` : null;
  const set = (patch: Partial<GeneratorOptions>) => setOptions((o) => ({ ...o, ...patch }));

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={() => {
        setDdl('');
        setTarget('typescript');
        setOptions(DEFAULT_OPTIONS);
      }}
      actions={
        <Button variant="outline" size="sm" onClick={() => setDdl(SAMPLE_DDL)}>
          Load sample
        </Button>
      }
    >
      <OptionsBar>
        <SelectOption label="Generate" value={target} options={TARGETS.map(({ value, label }) => ({ value, label }))} onValueChange={setTarget} triggerClassName="w-48" />
        <ToggleOption label="camelCase properties" checked={options.camelCase} onCheckedChange={(camelCase) => set({ camelCase })} />
        <ToggleOption label="Singular names" checked={options.singularize} onCheckedChange={(singularize) => set({ singularize })} />
        <ToggleOption
          label="Dates as Date"
          checked={options.datesAsDate}
          onCheckedChange={(datesAsDate) => set({ datesAsDate })}
          disabled={!supportsDates}
          hint={supportsDates ? undefined : 'Only for TypeScript and Zod'}
        />
        <ToggleOption
          label="Relations"
          checked={options.relations}
          onCheckedChange={(relations) => set({ relations })}
          disabled={!supportsRelations}
          hint={supportsRelations ? undefined : 'Only for ORM targets'}
        />
      </OptionsBar>

      <SplitPane>
        <CodeEditor
          label="SQL DDL (CREATE TABLE)"
          language="sql"
          value={ddl}
          onChange={setDdl}
          placeholder={'CREATE TABLE users (\n  id SERIAL PRIMARY KEY,\n  email VARCHAR(255) NOT NULL UNIQUE\n);'}
          error={errorText}
          errorLine={firstError?.line}
          minHeight="24rem"
        />
        <CodeEditor
          label={`${targetInfo?.label ?? 'Output'}${result.tableCount > 0 ? ` · ${result.tableCount} ${result.tableCount === 1 ? 'table' : 'tables'}` : ''}`}
          language={targetInfo?.language ?? 'typescript'}
          value={result.code}
          readOnly
          placeholder="Generated code appears here. MySQL, PostgreSQL, SQLite and SQL Server DDL are supported."
          minHeight="24rem"
          downloadFileName={`entities.${targetInfo?.extension ?? 'txt'}`}
        />
      </SplitPane>
      <p className="text-xs text-muted-foreground">
        Parsed locally in your browser. Review generated code before use: column types are mapped to the closest equivalent, and BIGINT/DECIMAL map to
        strings in TypeScript/Zod to avoid precision loss.
      </p>
    </ToolPageShell>
  );
}
