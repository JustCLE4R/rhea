/**
 * Pure PDF metadata extraction, normalization, JSON formatting, and stripping/updating logic.
 * `pdf-lib` is dynamically imported inside async functions only.
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

export interface EditablePdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

export const EMPTY_EDITABLE_METADATA: EditablePdfMetadata = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  creator: '',
  producer: '',
};

export interface InspectedPdfMetadata {
  pageCount: number;
  creationDate: string | null;
  modificationDate: string | null;
  hasXmpMetadataStream: boolean;
  fields: EditablePdfMetadata;
}

export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  const limit = Math.min(bytes.byteLength - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

function formatPdfError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/encrypt|password/i.test(raw)) {
    return 'This PDF is password-protected or encrypted. Decrypt it before editing metadata locally.';
  }
  return 'Unable to parse PDF structure — the file appears corrupted or truncated.';
}

export function parseKeywordsInput(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return trimmed.split(/\s+/).filter(Boolean);
}

export function normalizeMetadataFields(fields: EditablePdfMetadata): EditablePdfMetadata {
  return {
    title: fields.title.trim(),
    author: fields.author.trim(),
    subject: fields.subject.trim(),
    keywords: parseKeywordsInput(fields.keywords).join(', '),
    creator: fields.creator.trim(),
    producer: fields.producer.trim(),
  };
}

export function formatMetadataJson(
  fileName: string,
  fileSizeBytes: number,
  inspected: InspectedPdfMetadata,
  edited: EditablePdfMetadata,
  stripDatesAndXmp: boolean,
): string {
  const normalized = normalizeMetadataFields(edited);
  return JSON.stringify(
    {
      fileName,
      fileSizeBytes,
      pageCount: inspected.pageCount,
      original: {
        ...inspected.fields,
        creationDate: inspected.creationDate,
        modificationDate: inspected.modificationDate,
        hasXmpMetadataStream: inspected.hasXmpMetadataStream,
      },
      updated: {
        ...normalized,
        keywordsArray: parseKeywordsInput(normalized.keywords),
        stripDatesAndXmp,
      },
    },
    null,
    2,
  );
}

export async function readPdfMetadata(
  bytes: Uint8Array,
): Promise<{ metadata: InspectedPdfMetadata | null; error: string | null }> {
  if (bytes.byteLength === 0) {
    return { metadata: null, error: 'File is empty (0 bytes).' };
  }
  if (!hasPdfMagicBytes(bytes)) {
    return { metadata: null, error: 'Missing "%PDF-" file header — not a valid PDF document.' };
  }

  try {
    const { PDFDocument, PDFName } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const creation = doc.getCreationDate();
    const modification = doc.getModificationDate();
    const hasXmp = doc.catalog.has(PDFName.of('Metadata'));

    return {
      metadata: {
        pageCount: doc.getPageCount(),
        creationDate: creation ? creation.toISOString() : null,
        modificationDate: modification ? modification.toISOString() : null,
        hasXmpMetadataStream: hasXmp,
        fields: {
          title: doc.getTitle() ?? '',
          author: doc.getAuthor() ?? '',
          subject: doc.getSubject() ?? '',
          keywords: doc.getKeywords() ?? '',
          creator: doc.getCreator() ?? '',
          producer: doc.getProducer() ?? '',
        },
      },
      error: null,
    };
  } catch (err) {
    return { metadata: null, error: formatPdfError(err) };
  }
}

export async function writePdfMetadata(
  sourceBytes: Uint8Array,
  fields: EditablePdfMetadata,
  options: { stripDatesAndXmp?: boolean } = {},
): Promise<{ pdfBytes: Uint8Array<ArrayBuffer> | null; error: string | null }> {
  if (!hasPdfMagicBytes(sourceBytes)) {
    return {
      pdfBytes: null,
      error: 'Missing "%PDF-" file header — not a valid PDF document.',
    };
  }

  try {
    const { PDFDocument, PDFName } = await import('pdf-lib');
    const doc = await PDFDocument.load(sourceBytes, { updateMetadata: false });
    const clean = normalizeMetadataFields(fields);
    const keywordList = parseKeywordsInput(clean.keywords);

    doc.setTitle(clean.title);
    doc.setAuthor(clean.author);
    doc.setSubject(clean.subject);
    doc.setKeywords(keywordList);
    doc.setCreator(clean.creator);
    doc.setProducer(clean.producer);

    if (options.stripDatesAndXmp) {
      doc.catalog.delete(PDFName.of('Metadata'));
      const infoRef = doc.context.trailerInfo.Info;
      if (infoRef) {
        const infoDict = doc.context.lookup(infoRef);
        if (infoDict && 'delete' in infoDict && typeof infoDict.delete === 'function') {
          infoDict.delete(PDFName.of('CreationDate'));
          infoDict.delete(PDFName.of('ModDate'));
          if (!clean.title) infoDict.delete(PDFName.of('Title'));
          if (!clean.author) infoDict.delete(PDFName.of('Author'));
          if (!clean.subject) infoDict.delete(PDFName.of('Subject'));
          if (keywordList.length === 0) infoDict.delete(PDFName.of('Keywords'));
          if (!clean.creator) infoDict.delete(PDFName.of('Creator'));
          if (!clean.producer) infoDict.delete(PDFName.of('Producer'));
        }
      }
    }

    const saved = await doc.save();
    return { pdfBytes: new Uint8Array(saved), error: null };
  } catch (err) {
    return { pdfBytes: null, error: formatPdfError(err) };
  }
}
