import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { fillForm, filledFileName, type FormFieldInfo, inspectForm, missingRequired, validateValue } from './logic';

async function makeForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page1 = doc.addPage([600, 800]);
  const page2 = doc.addPage([600, 800]);
  const form = doc.getForm();
  const name = form.createTextField('applicant.name');
  name.setMaxLength(20);
  name.enableRequired();
  name.addToPage(page1, { x: 50, y: 700, width: 300, height: 24 });
  const notes = form.createTextField('notes');
  notes.enableMultiline();
  notes.addToPage(page2, { x: 50, y: 500, width: 400, height: 120 });
  const agree = form.createCheckBox('agree');
  agree.addToPage(page1, { x: 50, y: 650, width: 16, height: 16 });
  const country = form.createDropdown('country');
  country.addOptions(['Indonesia', 'Japan', 'UK']);
  country.addToPage(page1, { x: 50, y: 600, width: 200, height: 24 });
  const plan = form.createRadioGroup('plan');
  plan.addOptionToPage('basic', page1, { x: 50, y: 550, width: 16, height: 16 });
  plan.addOptionToPage('pro', page1, { x: 100, y: 550, width: 16, height: 16 });
  const tags = form.createOptionList('tags');
  tags.addOptions(['a', 'b', 'c']);
  tags.enableMultiselect();
  tags.addToPage(page2, { x: 50, y: 300, width: 120, height: 60 });
  const locked = form.createTextField('locked');
  locked.setText('fixed');
  locked.enableReadOnly();
  locked.addToPage(page2, { x: 50, y: 200, width: 120, height: 24 });
  return doc.save();
}

let formBytes: Uint8Array;
beforeAll(async () => {
  formBytes = await makeForm();
});

describe('inspectForm', () => {
  it('lists every field with its kind, page and constraints', async () => {
    const { fields, pageCount, error } = await inspectForm(formBytes);
    expect(error).toBeNull();
    expect(pageCount).toBe(2);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(byName['applicant.name']).toMatchObject({ kind: 'text', page: 1, required: true, maxLength: 20, multiline: false, value: '' });
    expect(byName.notes).toMatchObject({ kind: 'text', page: 2, multiline: true });
    expect(byName.agree).toMatchObject({ kind: 'checkbox', value: false });
    expect(byName.country).toMatchObject({ kind: 'dropdown', options: ['Indonesia', 'Japan', 'UK'] });
    expect(byName.plan).toMatchObject({ kind: 'radio', options: ['basic', 'pro'] });
    expect(byName.tags).toMatchObject({ kind: 'optionList', multiSelect: true, value: [] });
    expect(byName.locked).toMatchObject({ readOnly: true, value: 'fixed', page: 2 });
  });

  it('reports PDFs without forms as zero fields', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const result = await inspectForm(await doc.save());
    expect(result).toEqual({ fields: [], pageCount: 1, error: null });
  });

  it('rejects empty and corrupted files', async () => {
    expect((await inspectForm(new Uint8Array())).error).toBe('The file is empty.');
    expect((await inspectForm(new TextEncoder().encode('not a pdf at all'))).error).toContain('could not be read as a PDF');
  });
});

describe('fillForm', () => {
  it('writes values that read back after saving', async () => {
    const result = await fillForm(formBytes, { 'applicant.name': 'Ada Lovelace', notes: 'Line 1\nLine 2', agree: true, country: 'Japan', plan: 'pro', tags: ['a', 'c'], locked: 'ignored' }, { flatten: false });
    expect(result.error).toBeNull();
    expect(result.problems).toEqual([]);
    if (!result.bytes) throw new Error('no bytes');
    const { fields } = await inspectForm(result.bytes);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f.value]));
    expect(byName).toMatchObject({ 'applicant.name': 'Ada Lovelace', notes: 'Line 1\nLine 2', agree: true, country: 'Japan', plan: 'pro', tags: ['a', 'c'], locked: 'fixed' });
  });

  it('flattens the form (no fields remain)', async () => {
    const result = await fillForm(formBytes, { 'applicant.name': 'Ada' }, { flatten: true });
    if (!result.bytes) throw new Error(result.error ?? 'no bytes');
    expect((await inspectForm(result.bytes)).fields).toEqual([]);
  });

  it('reports unknown fields and non-Latin text the standard font cannot encode', async () => {
    const result = await fillForm(formBytes, { missing: 'x', 'applicant.name': '日本語' }, { flatten: false });
    expect(result.problems.find((p) => p.name === 'missing')?.message).toBe('Field not found.');
    const fontProblem = result.error ?? result.problems.find((p) => p.name === 'applicant.name')?.message ?? '';
    expect(fontProblem).toContain('non-Latin');
  });
});

describe('validation helpers', () => {
  const text: FormFieldInfo = { name: 't', kind: 'text', page: 1, readOnly: false, required: true, multiline: false, maxLength: 5, options: [], multiSelect: false, value: '' };
  const list: FormFieldInfo = { ...text, name: 'l', kind: 'optionList', options: ['a', 'b'], multiSelect: false, maxLength: null, value: [] };

  it('validates lengths, line breaks and options', () => {
    expect(validateValue(text, 'abc')).toBeNull();
    expect(validateValue(text, 'abcdef')).toBe('At most 5 characters.');
    expect(validateValue(text, 'a\nb')).toBe('This field is single-line.');
    expect(validateValue(list, ['a', 'b'])).toBe('Only one option can be selected.');
    expect(validateValue(list, ['z'])).toBe('Not one of the allowed options.');
    expect(validateValue({ ...text, readOnly: true }, 'whatever is long')).toBeNull();
  });

  it('lists missing required fields', () => {
    expect(missingRequired([text], {})).toEqual(['t']);
    expect(missingRequired([text], { t: 'ok' })).toEqual([]);
  });

  it('names output files', () => {
    expect(filledFileName('contract.PDF', false)).toBe('contract-filled.pdf');
    expect(filledFileName('.pdf', true)).toBe('form-flattened.pdf');
  });
});
