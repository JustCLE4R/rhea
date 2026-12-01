import type { PDFDocument, PDFField } from 'pdf-lib';

/**
 * PDF AcroForm inspection and filling with pdf-lib (loaded on demand). Pure byte-in/byte-out;
 * no DOM. XFA-only forms are not supported by pdf-lib and are reported as such.
 */

export type FieldKind = 'text' | 'checkbox' | 'dropdown' | 'optionList' | 'radio' | 'button' | 'signature' | 'unknown';

export interface FormFieldInfo {
  name: string;
  kind: FieldKind;
  /** 1-based page of the first widget, or null if unknown. */
  page: number | null;
  readOnly: boolean;
  required: boolean;
  multiline: boolean;
  maxLength: number | null;
  options: string[];
  multiSelect: boolean;
  /** Current value: string (text/radio/dropdown), boolean (checkbox) or string[] (option list). */
  value: string | boolean | string[];
}

export type FieldValue = string | boolean | string[];

export interface InspectResult {
  fields: FormFieldInfo[];
  pageCount: number;
  error: string | null;
}

export interface FillResult {
  bytes: Uint8Array | null;
  error: string | null;
  /** Fields that could not be set, with a reason. */
  problems: { name: string; message: string }[];
}

export const MAX_PDF_BYTES = 50 * 1024 * 1024;

function friendlyLoadError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/encrypt/i.test(message)) return 'This PDF is encrypted or password-protected. Remove the protection first (fillable forms usually are not encrypted).';
  return 'This file could not be read as a PDF (it may be corrupted or not a PDF).';
}

export async function inspectForm(bytes: Uint8Array): Promise<InspectResult> {
  if (bytes.length === 0) return { fields: [], pageCount: 0, error: 'The file is empty.' };
  if (bytes.length > MAX_PDF_BYTES) return { fields: [], pageCount: 0, error: 'The PDF is larger than 50 MB.' };
  const lib = await import('pdf-lib');
  let doc: PDFDocument;
  try {
    doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    return { fields: [], pageCount: 0, error: friendlyLoadError(error) };
  }
  const pages = doc.getPages();
  const pageIndexByRef = new Map(pages.map((page, i) => [page.ref.toString(), i + 1]));
  const form = doc.getForm();
  const fields: FormFieldInfo[] = [];
  for (const field of form.getFields()) {
    const widgets = field.acroField.getWidgets();
    const pageRef = widgets[0]?.P();
    const page = pageRef ? (pageIndexByRef.get(pageRef.toString()) ?? null) : null;
    const base = { name: field.getName(), page, readOnly: field.isReadOnly(), required: field.isRequired(), multiline: false, maxLength: null as number | null, options: [] as string[], multiSelect: false };
    if (field instanceof lib.PDFTextField) {
      fields.push({ ...base, kind: 'text', multiline: field.isMultiline(), maxLength: field.getMaxLength() ?? null, value: field.getText() ?? '' });
    } else if (field instanceof lib.PDFCheckBox) {
      fields.push({ ...base, kind: 'checkbox', value: field.isChecked() });
    } else if (field instanceof lib.PDFDropdown) {
      fields.push({ ...base, kind: 'dropdown', options: field.getOptions(), value: field.getSelected()[0] ?? '' });
    } else if (field instanceof lib.PDFOptionList) {
      fields.push({ ...base, kind: 'optionList', options: field.getOptions(), multiSelect: field.isMultiselect(), value: field.getSelected() });
    } else if (field instanceof lib.PDFRadioGroup) {
      fields.push({ ...base, kind: 'radio', options: field.getOptions(), value: field.getSelected() ?? '' });
    } else if (field instanceof lib.PDFButton) {
      fields.push({ ...base, kind: 'button', readOnly: true, value: '' });
    } else if (field instanceof lib.PDFSignature) {
      fields.push({ ...base, kind: 'signature', readOnly: true, value: '' });
    } else {
      fields.push({ ...base, kind: 'unknown', readOnly: true, value: '' });
    }
  }
  return { fields, pageCount: pages.length, error: null };
}

/** Validates a value against the field definition before writing it. */
export function validateValue(field: FormFieldInfo, value: FieldValue): string | null {
  if (field.readOnly) return null;
  if (field.kind === 'text') {
    if (typeof value !== 'string') return 'Expected text.';
    if (field.maxLength !== null && [...value].length > field.maxLength) return `At most ${field.maxLength} characters.`;
    if (!field.multiline && /[\r\n]/.test(value)) return 'This field is single-line.';
  }
  if ((field.kind === 'dropdown' || field.kind === 'radio') && typeof value === 'string' && value !== '' && !field.options.includes(value)) {
    return 'Not one of the allowed options.';
  }
  if (field.kind === 'optionList' && Array.isArray(value)) {
    if (value.some((v) => !field.options.includes(v))) return 'Not one of the allowed options.';
    if (!field.multiSelect && value.length > 1) return 'Only one option can be selected.';
  }
  if (field.kind === 'checkbox' && typeof value !== 'boolean') return 'Expected checked/unchecked.';
  return null;
}

export function missingRequired(fields: readonly FormFieldInfo[], values: Readonly<Record<string, FieldValue>>): string[] {
  return fields
    .filter((f) => f.required && !f.readOnly)
    .filter((f) => {
      const v = values[f.name] ?? f.value;
      return v === '' || v === false || (Array.isArray(v) && v.length === 0);
    })
    .map((f) => f.name);
}

export async function fillForm(bytes: Uint8Array, values: Readonly<Record<string, FieldValue>>, options: { flatten: boolean }): Promise<FillResult> {
  const lib = await import('pdf-lib');
  let doc: PDFDocument;
  try {
    doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    return { bytes: null, error: friendlyLoadError(error), problems: [] };
  }
  const form = doc.getForm();
  const problems: { name: string; message: string }[] = [];
  for (const [name, value] of Object.entries(values)) {
    let field: PDFField | undefined;
    try {
      field = form.getField(name);
    } catch {
      problems.push({ name, message: 'Field not found.' });
      continue;
    }
    if (field.isReadOnly()) continue;
    try {
      if (field instanceof lib.PDFTextField && typeof value === 'string') {
        if (value === '') field.setText(undefined);
        else field.setText(value);
      } else if (field instanceof lib.PDFCheckBox && typeof value === 'boolean') {
        if (value) field.check();
        else field.uncheck();
      } else if (field instanceof lib.PDFDropdown && typeof value === 'string') {
        if (value === '') field.clear();
        else field.select(value);
      } else if (field instanceof lib.PDFRadioGroup && typeof value === 'string') {
        if (value === '') field.clear();
        else field.select(value);
      } else if (field instanceof lib.PDFOptionList && Array.isArray(value)) {
        if (value.length === 0) field.clear();
        else field.select(value);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      problems.push({ name, message: /WinAnsi|cannot encode/i.test(message) ? 'Contains characters the form font cannot display (non-Latin text needs a form with an embedded Unicode font).' : message.slice(0, 200) });
    }
  }
  try {
    if (options.flatten) form.flatten();
    else form.updateFieldAppearances();
    return { bytes: await doc.save(), error: null, problems };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      bytes: null,
      error: /WinAnsi|cannot encode/i.test(message) ? 'Some text contains characters the form font cannot display (non-Latin text needs a form with an embedded Unicode font).' : 'The filled PDF could not be saved.',
      problems,
    };
  }
}

export function filledFileName(name: string, flatten: boolean): string {
  const base = name.replace(/\.pdf$/i, '') || 'form';
  return `${base}-${flatten ? 'flattened' : 'filled'}.pdf`;
}
