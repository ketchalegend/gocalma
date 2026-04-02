import type { Detection, ExtractedPdf, RedactionOptions, RedactionResult, TokenMappingEntry } from '../../types/domain';
import { applyVisualRedactions } from './pdf-redactor';
import { TokenService } from './token-service';
import { createKeyFilePayload, keyPayloadToBlob } from '../security/key-manager';
import { applyOcrOverlayRedactions, applyPixelLevelRedactionsForText } from '../ocr/ocr-redaction';
import { generateAuditTrail, auditTrailToBlob } from './audit-trail';
import { flattenAllPages } from './page-flattener';

export async function createRedactionPackage(
  pdf: ExtractedPdf,
  approvedDetections: Detection[],
  options: RedactionOptions = { mode: 'redact' },
): Promise<RedactionResult> {
  const { mode, perTypeMode, password, flattenPages } = options;
  const tokenService = new TokenService();

  const mappingsByPage = new Map<number, TokenMappingEntry[]>();
  const redactedTextByPage: string[] = [];

  for (const page of pdf.pages) {
    const onPage = approvedDetections.filter((d) => d.page === page.page);
    const previewText = page.text.trim().length > 0 ? page.text : (page.ocrText ?? '');
    const tokenized = tokenService.tokenizePage(page.page, previewText, onPage, mode, perTypeMode);
    mappingsByPage.set(page.page, tokenized.mappings);
    redactedTextByPage.push(tokenized.redactedText);
  }

  const mappings = Array.from(mappingsByPage.values()).reduce<TokenMappingEntry[]>((acc, curr) => acc.concat(curr), []);

  // Build replacement text lookup: original text -> token/replacement
  const replacementMap = new Map<string, string>();
  for (const m of mappings) {
    replacementMap.set(m.original, m.token);
  }

  const textDetections = approvedDetections.filter((d) => d.source !== 'ocr');
  const sigDetections = approvedDetections.filter(d => d.type === 'SIGNATURE');
  console.log(`[REDACT-DEBUG] Total approved: ${approvedDetections.length}, textDetections: ${textDetections.length}, SIGNATURE detections: ${sigDetections.length}`, sigDetections.map(d => ({ page: d.page, source: d.source, bbox: d.bbox })));
  const visualRedactedBytes =
    typeof document !== 'undefined' && textDetections.length > 0
      ? await applyPixelLevelRedactionsForText(pdf.bytes, textDetections, pdf, mode, perTypeMode, replacementMap)
      : await applyVisualRedactions(pdf.bytes, textDetections, mode, perTypeMode);
  const ocrDetections = approvedDetections.filter((d) => d.source === 'ocr');
  let redactedPdfBytes = await applyOcrOverlayRedactions(visualRedactedBytes, ocrDetections, pdf, mode, perTypeMode, replacementMap);

  // Optional full page flattening for maximum security
  if (flattenPages) {
    redactedPdfBytes = await flattenAllPages(new Uint8Array(redactedPdfBytes));
  }

  const redactedPdfBuffer = new Uint8Array(redactedPdfBytes);
  const keyPayload = await createKeyFilePayload(mappings, pdf.bytes, redactedPdfBuffer, pdf.fileName, password);

  // Generate audit trail
  const audit = await generateAuditTrail(
    approvedDetections,
    pdf.bytes,
    pdf.pages.length,
    mode,
    !!password,
    !!flattenPages,
  );

  return {
    redactedPdfBlob: new Blob([redactedPdfBuffer], { type: 'application/pdf' }),
    encryptedKeyBlob: keyPayloadToBlob(keyPayload),
    auditTrailBlob: auditTrailToBlob(audit),
    approvedDetections,
    metricsSnapshot: {
      detectionCount: approvedDetections.length,
      approvedCount: approvedDetections.length,
    },
    redactedTextByPage,
  };
}
