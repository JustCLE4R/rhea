import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type KeyValueRow, newRow } from './logic';

export interface KeyValueEditorProps {
  label: string;
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}

/** Editable list of enabled/key/value rows; always keeps one empty row at the end. */
export function KeyValueEditor({ label, rows, onChange, keyPlaceholder = 'Name', valuePlaceholder = 'Value' }: KeyValueEditorProps) {
  const idBase = useId();
  const update = (id: string, patch: Partial<KeyValueRow>) => {
    const next = rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
    const last = next.at(-1);
    if (last && (last.key !== '' || last.value !== '')) next.push(newRow());
    onChange(next);
  };
  const remove = (id: string) => {
    const next = rows.filter((row) => row.id !== id);
    onChange(next.length > 0 ? next : [newRow()]);
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">{label}</legend>
      {rows.map((row, index) => {
        const isPlaceholder = index === rows.length - 1 && row.key === '' && row.value === '';
        return (
          <div key={row.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={row.enabled}
              onChange={(e) => update(row.id, { enabled: e.target.checked })}
              aria-label={`Enable ${label.toLowerCase()} row ${index + 1}`}
              className="size-4 shrink-0 accent-primary"
              disabled={isPlaceholder}
            />
            <Input
              id={`${idBase}-k-${row.id}`}
              value={row.key}
              placeholder={keyPlaceholder}
              aria-label={`${label} name ${index + 1}`}
              onChange={(e) => update(row.id, { key: e.target.value })}
              className="h-8 font-mono text-xs"
              spellCheck={false}
              autoComplete="off"
            />
            <Input
              value={row.value}
              placeholder={valuePlaceholder}
              aria-label={`${label} value ${index + 1}`}
              onChange={(e) => update(row.id, { value: e.target.value })}
              className="h-8 font-mono text-xs"
              spellCheck={false}
              autoComplete="off"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              onClick={() => remove(row.id)}
              disabled={isPlaceholder}
              aria-label={`Remove ${label.toLowerCase()} row ${index + 1}`}
              title="Remove"
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        );
      })}
      <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => onChange([...rows, newRow()])}>
        <Plus aria-hidden />
        Add row
      </Button>
    </fieldset>
  );
}
