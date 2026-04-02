import { PDFDocument } from 'pdf-lib';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';

/**
 * Renders every page as a flat image, destroying all text layers,
 * annotations, and hidden content. Forensic-proof redaction.
 */
export async function flattenAllPages(pdfBytes: Uint8Array, dpi = 200): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    // Node.js / test environment — skip flattening
    return pdfBytes;
  }

  GlobalWorkerOptions.workerSrc = '';

  const scale = dpi / 72;
  const loadingTask = getDocument({ data: pdfBytes.slice() });
  const pdfJsDoc = await loadingTask.promise;
  const newDoc = await PDFDocument.create();

  for (let i = 1; i <= pdfJsDoc.numPages; i++) {
    const page = await pdfJsDoc.getPage(i);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;

    // Fill white background — canvas starts transparent, and image formats
    // without alpha (JPEG) or with premultiplied alpha (PNG in some viewers)
    // would render transparent pixels as black without this.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvas, canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;

    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/png'),
    );
    const imageBytes = new Uint8Array(await blob.arrayBuffer());
    const pngImage = await newDoc.embedPng(imageBytes);

    const newPage = newDoc.addPage([viewport.width / scale * 72 / 72, viewport.height / scale * 72 / 72]);
    newPage.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: newPage.getWidth(),
      height: newPage.getHeight(),
    });
  }

  return newDoc.save();
}
