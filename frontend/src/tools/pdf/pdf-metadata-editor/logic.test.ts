import { describe, expect, it } from 'vitest';
import {
  EMPTY_EDITABLE_METADATA,
  formatMetadataJson,
  parseKeywordsInput,
  readPdfMetadata,
  writePdfMetadata,
} from './logic';

async function createSampleAnnotatedPdf(): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([400, 600]);
  doc.setTitle('Quarterly Report');
  doc.setAuthor('Alice Example');
  doc.setSubject('Finance');
  doc.setKeywords(['q4', 'audit', '2026']);
  doc.setCreator('Utilix Test Suite');
  doc.setProducer('Custom Producer 1.0');
  doc.setCreationDate(new Date('2026-01-15T00:00:00.000Z'));
  return new Uint8Array(await doc.save());
}

describe('pdf-metadata-editor logic', () => {
  it('parses comma-separated and whitespace-separated keyword strings cleanly', () => {
    expect(parseKeywordsInput('')).toEqual([]);
    expect(parseKeywordsInput('  alpha, beta , gamma  ')).toEqual(['alpha', 'beta', 'gamma']);
    expect(parseKeywordsInput('one two three')).toEqual(['one', 'two', 'three']);
  });

  it('reads existing PDF metadata and rejects invalid or empty files', async () => {
    expect((await readPdfMetadata(new Uint8Array())).error).toMatch(/empty/i);
    expect((await readPdfMetadata(new TextEncoder().encode('hello'))).error).toMatch(
      /Missing "%PDF-"/,
    );

    const pdf = await createSampleAnnotatedPdf();
    const res = await readPdfMetadata(pdf);
    expect(res.error).toBeNull();
    expect(res.metadata?.pageCount).toBe(1);
    expect(res.metadata?.fields.title).toBe('Quarterly Report');
    expect(res.metadata?.fields.author).toBe('Alice Example');
    expect(res.metadata?.fields.producer).toBe('Custom Producer 1.0');

    if (res.metadata) {
      const json = formatMetadataJson('report.pdf', pdf.byteLength, res.metadata, res.metadata.fields, false);
      expect(JSON.parse(json).original.title).toBe('Quarterly Report');
    }
  });

  it('updates metadata fields and strips all metadata + dates cleanly', async () => {
    const pdf = await createSampleAnnotatedPdf();

    const updated = await writePdfMetadata(pdf, {
      title: 'Public Release',
      author: 'Engineering',
      subject: 'Spec',
      keywords: 'api, v2',
      creator: 'Utilix',
      producer: 'Utilix PDF',
    });
    expect(updated.error).toBeNull();
    if (!updated.pdfBytes) throw new Error('Expected updated pdfBytes');

    const reread = await readPdfMetadata(updated.pdfBytes);
    expect(reread.metadata?.fields.title).toBe('Public Release');
    expect(reread.metadata?.fields.author).toBe('Engineering');
    expect(reread.metadata?.fields.producer).toBe('Utilix PDF');

    const stripped = await writePdfMetadata(updated.pdfBytes, EMPTY_EDITABLE_METADATA, {
      stripDatesAndXmp: true,
    });
    expect(stripped.error).toBeNull();
    if (!stripped.pdfBytes) throw new Error('Expected stripped pdfBytes');

    const afterStrip = await readPdfMetadata(stripped.pdfBytes);
    expect(afterStrip.metadata?.fields).toEqual(EMPTY_EDITABLE_METADATA);
    expect(afterStrip.metadata?.creationDate).toBeNull();
    expect(afterStrip.metadata?.modificationDate).toBeNull();
  });
});
