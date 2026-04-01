import { PDFDocument, rgb } from 'pdf-lib';
import type { Detection, PiiType, RedactionMode } from '../../types/domain';
import { assertPdfHeader } from '../pdf/guards';
import { scrubMetadata } from './metadata-scrub';

interface ModeStyle {
  color: ReturnType<typeof rgb>;
  opacity: number;
}

function getModeStyle(mode: RedactionMode): ModeStyle {
  switch (mode) {
    case 'redact':
      return { color: rgb(0, 0, 0), opacity: 1.0 };
    case 'mask':
      return { color: rgb(0.3, 0.3, 0.3), opacity: 1.0 };
    case 'hash':
      return { color: rgb(0.1, 0.1, 0.4), opacity: 1.0 };
    case 'highlight':
      return { color: rgb(1, 1, 0), opacity: 0.3 };
    case 'synthesize':
      return { color: rgb(0, 0.5, 0.5), opacity: 1.0 };
  }
}

export async function applyVisualRedactions(
  pdfBytes: Uint8Array,
  approvedDetections: Detection[],
  mode: RedactionMode = 'redact',
  perTypeMode?: Partial<Record<PiiType, RedactionMode>>,
): Promise<Uint8Array> {
  const stableBytes = Uint8Array.from(pdfBytes);
  assertPdfHeader(stableBytes, 'Visual redaction');
  const pdfDoc = await PDFDocument.load(stableBytes);
  const pages = pdfDoc.getPages();

  for (const detection of approvedDetections) {
    if (detection.source === 'ocr') continue;
    const page = pages[detection.page - 1];
    if (!page) continue;

    // Skip detections with no valid coordinates
    if (detection.bbox.x === 0 && detection.bbox.y === 0 && detection.bbox.width === 0 && detection.bbox.height === 0) continue;

    const effectiveMode = perTypeMode?.[detection.type] ?? mode;
    const style = getModeStyle(effectiveMode);

    const segments =
      detection.segments && detection.segments.length > 0
        ? detection.segments
        : [detection.bbox];

    segments.filter(s => s.width > 0 && s.height > 0).forEach((segment) => {
      page.drawRectangle({
        x: segment.x,
        y: Math.max(segment.y, 0),
        width: Math.max(segment.width, 12),
        height: Math.max(segment.height, 10),
        color: style.color,
        opacity: style.opacity,
      });
    });
  }

  // Always scrub metadata from redacted PDFs
  scrubMetadata(pdfDoc);

  return pdfDoc.save();
}
