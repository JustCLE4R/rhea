import { FileSpreadsheet, Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  SAMPLE_CSV_IMPORT,
  createInitialTable,
  formatTableOutput,
  parseDelimitedTable,
  type ColumnAlignment,
  type TableModel,
  type TableOutputFormat,
} from './logic';
import { toolMeta } from './meta';

const FORMAT_OPTIONS: readonly { value: TableOutputFormat; label: string }[] = [
  { value: 'markdown', label: 'Markdown' },
  { value: 'html', label: 'HTML <table>' },
  { value: 'csv', label: 'CSV' },
];

const ALIGN_OPTIONS: readonly { value: ColumnAlignment; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
];

export default function MarkdownTableGeneratorTool() {
  const importId = useId();

  const [table, setTable] = useState<TableModel>(() => createInitialTable());
  const [format, setFormat] = useState<TableOutputFormat>('markdown');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const output = useMemo(() => formatTableOutput(table, format), [table, format]);

  function handleAddColumn() {
    setTable((prev) => ({
      headers: [...prev.headers, `Column ${prev.headers.length + 1}`],
      alignments: [...prev.alignments, 'left'],
      rows: prev.rows.map((r) => [...r, '']),
    }));
  }

  function handleRemoveColumn(colIdx: number) {
    if (table.headers.length <= 1) return;
    setTable((prev) => ({
      headers: prev.headers.filter((_, i) => i !== colIdx),
      alignments: prev.alignments.filter((_, i) => i !== colIdx),
      rows: prev.rows.map((r) => r.filter((_, i) => i !== colIdx)),
    }));
  }

  function handleAddRow() {
    setTable((prev) => ({
      ...prev,
      rows: [...prev.rows, Array.from({ length: prev.headers.length }, () => '')],
    }));
  }

  function handleRemoveRow(rowIdx: number) {
    if (table.rows.length <= 1) return;
    setTable((prev) => ({
      ...prev,
      rows: prev.rows.filter((_, i) => i !== rowIdx),
    }));
  }

  function handleImportCsv(source = importText) {
    const res = parseDelimitedTable(source);
    if (res.error) {
      setImportError(res.error);
      return;
    }
    if (res.table) {
      setTable(res.table);
      setImportError(null);
    }
  }

  function handleReset() {
    setTable(createInitialTable());
    setFormat('markdown');
    setImportText('');
    setImportError(null);
  }

  const downloadFileName =
    format === 'markdown' ? 'table.md' : format === 'html' ? 'table.html' : 'table.csv';

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setImportText(SAMPLE_CSV_IMPORT);
            handleImportCsv(SAMPLE_CSV_IMPORT);
          }}
        >
          <FileSpreadsheet aria-hidden />
          Load CSV sample
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {/* CSV / TSV Importer */}
        <section className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={importId}>Import from CSV or TSV (optional)</Label>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!importText.trim()}
              onClick={() => handleImportCsv()}
            >
              Import into grid
            </Button>
          </div>
          <Textarea
            id={importId}
            rows={2}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste comma- or tab-separated rows here and click Import into grid…"
            className="font-mono text-xs"
          />
          {importError && (
            <p role="alert" className="text-xs text-destructive">
              {importError}
            </p>
          )}
        </section>

        {/* Interactive Grid */}
        <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Interactive Table Grid</h2>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="xs" onClick={handleAddRow}>
                <Plus aria-hidden />
                Add row
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={handleAddColumn}>
                <Plus aria-hidden />
                Add column
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-[32rem] border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/40">
                  {table.headers.map((header, colIdx) => (
                    <th key={colIdx} className="p-2 text-left align-top">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-1">
                          <Input
                            value={header}
                            aria-label={`Header column ${colIdx + 1}`}
                            onChange={(e) =>
                              setTable((prev) => ({
                                ...prev,
                                headers: prev.headers.map((h, i) =>
                                  i === colIdx ? e.target.value : h,
                                ),
                              }))
                            }
                            className="h-8 font-semibold"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={table.headers.length <= 1}
                            onClick={() => handleRemoveColumn(colIdx)}
                            aria-label={`Delete column ${colIdx + 1}`}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                        <SelectOption
                          label="Align"
                          value={table.alignments[colIdx] ?? 'left'}
                          options={ALIGN_OPTIONS}
                          onValueChange={(align) =>
                            setTable((prev) => ({
                              ...prev,
                              alignments: prev.alignments.map((a, i) =>
                                i === colIdx ? align : a,
                              ),
                            }))
                          }
                          triggerClassName="w-24"
                        />
                      </div>
                    </th>
                  ))}
                  <th className="w-10 p-2" aria-label="Row actions" />
                </tr>
              </thead>

              <tbody className="divide-y">
                {table.rows.map((row, rowIdx) => (
                  <tr key={rowIdx}>
                    {table.headers.map((_, colIdx) => (
                      <td key={colIdx} className="p-2">
                        <Input
                          value={row[colIdx] ?? ''}
                          aria-label={`Row ${rowIdx + 1} column ${colIdx + 1}`}
                          onChange={(e) =>
                            setTable((prev) => ({
                              ...prev,
                              rows: prev.rows.map((r, rIdx) =>
                                rIdx === rowIdx
                                  ? r.map((c, cIdx) => (cIdx === colIdx ? e.target.value : c))
                                  : r,
                              ),
                            }))
                          }
                          className="h-8"
                        />
                      </td>
                    ))}
                    <td className="p-2 text-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={table.rows.length <= 1}
                        onClick={() => handleRemoveRow(rowIdx)}
                        aria-label={`Delete row ${rowIdx + 1}`}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Output CodeEditor */}
        <div className="flex flex-col gap-3">
          <OptionsBar>
            <SelectOption
              label="Output format"
              value={format}
              options={FORMAT_OPTIONS}
              onValueChange={setFormat}
              triggerClassName="w-40"
            />
          </OptionsBar>

          <CodeEditor
            label="Generated Table Output"
            language={format}
            value={output}
            readOnly
            minHeight="14rem"
            downloadFileName={downloadFileName}
          />
        </div>
      </div>
    </ToolPageShell>
  );
}
