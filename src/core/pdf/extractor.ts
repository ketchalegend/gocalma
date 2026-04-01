import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ExtractedPage, ExtractedPdf, PageCharSpan, PageTextItem } from '../../types/domain';

// Polyfill: ReadableStream async iteration (Symbol.asyncIterator) is not available
// in all browsers. pdfjs-dist v5.x uses `for await...of` on ReadableStream internally,
// which fails without this polyfill.
if (typeof ReadableStream !== 'undefined' && !(Symbol.asyncIterator in ReadableStream.prototype)) {
  (ReadableStream.prototype as unknown as Record<symbol, unknown>)[Symbol.asyncIterator] = async function* (this: ReadableStream) {
    const reader = this.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
  };
}

let workerConfigured = false;

async function ensureWorkerConfigured() {
  if (workerConfigured) return;

  try {
    // Only set worker in browser environments (not in Node.js test environments)
    // Check if we're in a browser by looking for window and document globals
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const workerModule = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
      const url = workerModule.default;
      
      // Set the worker src if we have a valid URL string
      if (typeof url === 'string' && url.trim().length > 0) {
        GlobalWorkerOptions.workerSrc = url;
      }
    }
  } catch (err) {
    // Silently ignore errors - PDF.js can work without workers
  }

  workerConfigured = true;
}

function buildPageText(items: PageTextItem[]): { text: string; spans: PageCharSpan[] } {
  let text = '';
  const spans: PageCharSpan[] = [];
  let previousItem: PageTextItem | null = null;

  items.forEach((item) => {
    if (previousItem) {
      const yDelta = Math.abs(item.y - previousItem.y);
      const sameLine = yDelta <= Math.max(2, previousItem.height * 0.35);

      if (!sameLine) {
        text += '\n';
      } else {
        const previousRight = previousItem.x + previousItem.width;
        const gap = item.x - previousRight;
        const minWordGap = Math.max(1.5, previousItem.height * 0.16);
        if (gap > minWordGap) {
          text += ' ';
        }
      }
    }

    const start = text.length;
    text += item.text;
    const end = text.length;
    spans.push({ start, end, item });
    previousItem = item;
  });

  return { text, spans };
}

export async function extractPdf(file: File): Promise<ExtractedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return extractPdfFromBytes(bytes, file.name);
}

export async function extractPdfFromBytes(bytes: Uint8Array, fileName: string): Promise<ExtractedPdf> {
  await ensureWorkerConfigured();
  const parseBytes = Uint8Array.from(bytes);

  const doc = await getDocument({
    data: parseBytes,
    // Avoid worker boot issues in some local dev/browser combinations.
    disableWorker: true,
  } as unknown as Parameters<typeof getDocument>[0]).promise;
  const pages: ExtractedPage[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
    const page = await doc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();

    const items: PageTextItem[] = content.items
      .map((item) => {
        if (!('str' in item) || typeof item.str !== 'string') return null;

        const x = item.transform[4] ?? 0;
        const y = item.transform[5] ?? 0;

        // Strip decorative noise characters from text items (common in designed PDFs/CVs)
        const cleaned = item.str
          .replace(/[|~•·■□▪▫●○◆◇★☆►▸▹→←↑↓\uf000-\uf8ff]/gu, '')
          .replace(/\s+/g, ' ')
          .trim();

        return {
          text: cleaned,
          x,
          y,
          width: item.width ?? 0,
          height: item.height ?? 10,
        } as PageTextItem;
      })
      .filter((item): item is PageTextItem => {
        if (!item || !item.text.trim()) return false;
        return true;
      })
      .sort((a, b) => {
        const yDelta = b.y - a.y;
        if (Math.abs(yDelta) > 2) return yDelta;
        return a.x - b.x;
      });

    const { text, spans } = buildPageText(items);

    pages.push({
      page: pageNum,
      width: viewport.width,
      height: viewport.height,
      text,
      items,
      spans,
    });
  }

  return { fileName, bytes: Uint8Array.from(bytes), pages };
}
