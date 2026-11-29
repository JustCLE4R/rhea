import { Download, Loader2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import {
  calculateInvoiceTotals,
  createDefaultInvoiceDraft,
  formatMoney,
  generateInvoicePdf,
  type CurrencyCode,
  type DiscountMode,
  type DocumentHeading,
  type InvoiceDraft,
  type InvoiceLineItem,
} from './logic';
import { toolMeta } from './meta';

const HEADING_OPTIONS: readonly { value: DocumentHeading; label: string }[] = [
  { value: 'INVOICE', label: 'Invoice' },
  { value: 'RECEIPT', label: 'Receipt' },
];

const CURRENCY_OPTIONS: readonly { value: CurrencyCode; label: string }[] = [
  { value: 'USD', label: 'USD ($)' },
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'GBP', label: 'GBP (£)' },
  { value: 'CAD', label: 'CAD (CA$)' },
  { value: 'AUD', label: 'AUD (A$)' },
  { value: 'SGD', label: 'SGD (S$)' },
  { value: 'JPY', label: 'JPY (¥)' },
  { value: 'IDR', label: 'IDR (Rp)' },
];

const DISCOUNT_OPTIONS: readonly { value: DiscountMode; label: string }[] = [
  { value: 'percent', label: 'Percentage (%)' },
  { value: 'fixed', label: 'Fixed Amount' },
];

export default function InvoicePdfGeneratorTool() {
  const invNumId = useId();
  const issueDateId = useId();
  const dueDateId = useId();
  const senderNameId = useId();
  const senderDetailsId = useId();
  const clientNameId = useId();
  const clientDetailsId = useId();
  const discountValId = useId();
  const taxPctId = useId();
  const notesId = useId();

  // Lazy initializer avoids calling setState in useEffect
  const [draft, setDraft] = useState<InvoiceDraft>(() => createDefaultInvoiceDraft());
  const [isGenerating, setIsGenerating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const totals = useMemo(() => calculateInvoiceTotals(draft), [draft]);

  function updateDraft<K extends keyof InvoiceDraft>(key: K, value: InvoiceDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setActionError(null);
    setStatusMsg(null);
  }

  function updateItem(id: string, patch: Partial<InvoiceLineItem>) {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
    setActionError(null);
    setStatusMsg(null);
  }

  function handleAddItem() {
    setDraft((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: crypto.randomUUID(),
          description: '',
          quantity: 1,
          unitPrice: 0,
        },
      ],
    }));
    setStatusMsg(null);
  }

  function handleRemoveItem(id: string) {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((it) => it.id !== id) : prev.items,
    }));
    setStatusMsg(null);
  }

  async function handleGeneratePdf() {
    setActionError(null);
    setStatusMsg(null);
    setIsGenerating(true);

    const res = await generateInvoicePdf(draft);
    setIsGenerating(false);

    if (res.error || !res.pdfBytes) {
      setActionError(res.error ?? 'Failed to generate PDF.');
      return;
    }

    const safeNum = (draft.invoiceNumber.trim() || 'invoice').replace(/[<>:"/\\|?*]+/g, '-');
    const outName = `${safeNum.toLowerCase()}.pdf`;
    const blob = new Blob([res.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, outName);
    setStatusMsg(
      `Generated ${outName} (${formatNumber(res.pageCount)} ${res.pageCount === 1 ? 'page' : 'pages'}, ${formatBytes(blob.size)}).`,
    );
  }

  function handleReset() {
    setDraft(createDefaultInvoiceDraft());
    setActionError(null);
    setStatusMsg(null);
  }

  const displayError = actionError ?? totals.error;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Generated locally in your browser — client names, rates, and totals are never stored or
            transmitted anywhere.
          </span>
        </div>

        <OptionsBar>
          <SelectOption
            label="Document"
            value={draft.documentHeading}
            options={HEADING_OPTIONS}
            onValueChange={(v) => updateDraft('documentHeading', v)}
            triggerClassName="w-32"
          />
          <SelectOption
            label="Currency"
            value={draft.currency}
            options={CURRENCY_OPTIONS}
            onValueChange={(v) => updateDraft('currency', v)}
            triggerClassName="w-36"
          />
        </OptionsBar>

        {displayError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {displayError}
          </div>
        )}

        {/* Metadata & Parties */}
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">Invoice Details</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={invNumId}>Number</Label>
              <Input
                id={invNumId}
                value={draft.invoiceNumber}
                onChange={(e) => updateDraft('invoiceNumber', e.target.value)}
                placeholder="INV-1001"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={issueDateId}>Issue date</Label>
              <Input
                id={issueDateId}
                type="date"
                value={draft.issueDate}
                onChange={(e) => updateDraft('issueDate', e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={dueDateId}>Due date</Label>
              <Input
                id={dueDateId}
                type="date"
                value={draft.dueDate}
                onChange={(e) => updateDraft('dueDate', e.target.value)}
              />
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">From (Sender)</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={senderNameId}>Business / Name</Label>
              <Input
                id={senderNameId}
                value={draft.senderName}
                onChange={(e) => updateDraft('senderName', e.target.value)}
                placeholder="Your company name"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={senderDetailsId}>Address & contact</Label>
              <Textarea
                id={senderDetailsId}
                rows={3}
                value={draft.senderDetails}
                onChange={(e) => updateDraft('senderDetails', e.target.value)}
                placeholder="Street, City, Email"
              />
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">Bill To (Client)</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={clientNameId}>Client / Organization</Label>
              <Input
                id={clientNameId}
                value={draft.clientName}
                onChange={(e) => updateDraft('clientName', e.target.value)}
                placeholder="Client name"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={clientDetailsId}>Client address & contact</Label>
              <Textarea
                id={clientDetailsId}
                rows={3}
                value={draft.clientDetails}
                onChange={(e) => updateDraft('clientDetails', e.target.value)}
                placeholder="Client billing address & email"
              />
            </div>
          </section>
        </div>

        {/* Line Items */}
        <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Line Items</h2>
            <Button type="button" variant="outline" size="sm" onClick={handleAddItem}>
              <Plus aria-hidden />
              Add item
            </Button>
          </div>

          <div className="flex flex-col gap-2.5">
            {draft.items.map((item, idx) => {
              const lineTotal = totals.computedItems[idx]?.lineTotal ?? 0;
              return (
                <div
                  key={item.id}
                  className="grid grid-cols-1 items-end gap-2.5 rounded-md border bg-background p-3 sm:grid-cols-12"
                >
                  <div className="flex flex-col gap-1 sm:col-span-6">
                    <Label htmlFor={`desc-${item.id}`} className="text-xs text-muted-foreground">
                      Description #{idx + 1}
                    </Label>
                    <Input
                      id={`desc-${item.id}`}
                      value={item.description}
                      onChange={(e) => updateItem(item.id, { description: e.target.value })}
                      placeholder="Deliverable or service description"
                    />
                  </div>

                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <Label htmlFor={`qty-${item.id}`} className="text-xs text-muted-foreground">
                      Qty
                    </Label>
                    <Input
                      id={`qty-${item.id}`}
                      type="number"
                      min={0}
                      step="any"
                      value={item.quantity}
                      onChange={(e) =>
                        updateItem(item.id, { quantity: Number(e.target.value || 0) })
                      }
                    />
                  </div>

                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <Label htmlFor={`price-${item.id}`} className="text-xs text-muted-foreground">
                      Unit price
                    </Label>
                    <Input
                      id={`price-${item.id}`}
                      type="number"
                      min={0}
                      step="any"
                      value={item.unitPrice}
                      onChange={(e) =>
                        updateItem(item.id, { unitPrice: Number(e.target.value || 0) })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:col-span-2 sm:justify-end">
                    <span className="font-mono text-sm font-medium">
                      {formatMoney(lineTotal, draft.currency)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={draft.items.length <= 1}
                      onClick={() => handleRemoveItem(item.id)}
                      aria-label={`Remove line item ${idx + 1}`}
                      title="Remove line item"
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Notes + Totals Summary */}
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={notesId}>Notes / Payment Terms</Label>
              <Textarea
                id={notesId}
                rows={5}
                value={draft.notes}
                onChange={(e) => updateDraft('notes', e.target.value)}
                placeholder="Bank details, payment deadline, or thank-you message"
              />
            </div>
          </section>

          <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">Discounts, Tax & Summary</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <SelectOption
                label="Discount"
                value={draft.discountMode}
                options={DISCOUNT_OPTIONS}
                onValueChange={(v) => updateDraft('discountMode', v)}
                triggerClassName="w-40"
              />

              <div className="flex items-center gap-2">
                <Label htmlFor={discountValId} className="text-sm text-muted-foreground">
                  Value
                </Label>
                <Input
                  id={discountValId}
                  type="number"
                  min={0}
                  step="any"
                  value={draft.discountValue}
                  onChange={(e) => updateDraft('discountValue', Number(e.target.value || 0))}
                  className="h-8"
                />
              </div>

              <div className="flex items-center gap-2 sm:col-span-2">
                <Label htmlFor={taxPctId} className="text-sm text-muted-foreground">
                  Tax (%)
                </Label>
                <Input
                  id={taxPctId}
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={draft.taxPercent}
                  onChange={(e) => updateDraft('taxPercent', Number(e.target.value || 0))}
                  className="h-8 w-28"
                />
              </div>
            </div>

            <Separator />

            <dl className="flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="font-mono">{formatMoney(totals.subtotal, draft.currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="font-mono">
                  -{formatMoney(totals.discountAmount, draft.currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Tax ({draft.taxPercent}%)</dt>
                <dd className="font-mono">{formatMoney(totals.taxAmount, draft.currency)}</dd>
              </div>
              <Separator className="my-1" />
              <div className="flex justify-between text-base font-semibold">
                <dt>Total Due</dt>
                <dd className="font-mono text-primary">
                  {formatMoney(totals.grandTotal, draft.currency)}
                </dd>
              </div>
            </dl>

            <div className="mt-auto flex justify-end pt-2">
              <Button
                type="button"
                disabled={isGenerating || Boolean(totals.error)}
                onClick={() => void handleGeneratePdf()}
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="animate-spin" aria-hidden />
                    Generating PDF…
                  </>
                ) : (
                  <>
                    <Download aria-hidden />
                    Generate & download PDF
                  </>
                )}
              </Button>
            </div>
          </section>
        </div>

        {statusMsg && (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
          >
            {statusMsg}
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
