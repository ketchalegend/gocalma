import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { scrubMetadata } from '../core/redaction/metadata-scrub';

describe('Metadata Scrubbing', () => {
  it('removes author, title, subject, and keywords from PDF', async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle('Secret Title');
    pdfDoc.setAuthor('John Doe');
    pdfDoc.setSubject('Confidential');
    pdfDoc.setKeywords(['secret', 'private']);
    pdfDoc.addPage();

    scrubMetadata(pdfDoc);

    expect(pdfDoc.getTitle()).toBe('');
    expect(pdfDoc.getAuthor()).toBe('');
    expect(pdfDoc.getSubject()).toBe('');
    expect(pdfDoc.getKeywords()).toBe('');
    expect(pdfDoc.getProducer()).toBe('GoCalma');
    expect(pdfDoc.getCreator()).toBe('GoCalma');
  });

  it('resets creation and modification dates', async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setCreationDate(new Date('2024-01-01'));
    pdfDoc.setModificationDate(new Date('2024-06-15'));
    pdfDoc.addPage();

    scrubMetadata(pdfDoc);

    expect(pdfDoc.getCreationDate()?.getTime()).toBe(0);
    expect(pdfDoc.getModificationDate()?.getTime()).toBe(0);
  });

  it('does not crash on PDF without metadata', async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage();

    expect(() => scrubMetadata(pdfDoc)).not.toThrow();
  });
});
