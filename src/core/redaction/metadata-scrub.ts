import type { PDFDocument } from 'pdf-lib';

/**
 * Strips all identity-leaking metadata from a PDF document.
 * Called automatically during redaction — no user toggle needed.
 */
export function scrubMetadata(pdfDoc: PDFDocument): void {
  pdfDoc.setTitle('');
  pdfDoc.setAuthor('');
  pdfDoc.setSubject('');
  pdfDoc.setKeywords([]);
  pdfDoc.setProducer('GoCalma');
  pdfDoc.setCreator('GoCalma');
  pdfDoc.setCreationDate(new Date(0));
  pdfDoc.setModificationDate(new Date(0));

  // Remove XMP metadata stream if present
  const catalog = pdfDoc.catalog;
  if (catalog.has('Metadata' as any)) {
    catalog.delete('Metadata' as any);
  }
}
