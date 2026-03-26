import type { AuditTrail, Detection, PiiType, RedactionMode } from '../../types/domain';
import { computeRiskScore, riskSeverity } from './risk-score';
import { hashBytes } from '../security/key-manager';

const GOCALMA_VERSION = '2.0.0';

export async function generateAuditTrail(
  detections: Detection[],
  originalPdfBytes: Uint8Array,
  pageCount: number,
  mode: RedactionMode,
  passwordProtected: boolean,
  pagesFlattened: boolean,
): Promise<AuditTrail> {
  const docHash = await hashBytes(originalPdfBytes);

  const detectionsByType: Partial<Record<PiiType, number>> = {};
  for (const d of detections) {
    detectionsByType[d.type] = (detectionsByType[d.type] ?? 0) + 1;
  }

  const score = computeRiskScore(detections);

  return {
    timestamp: new Date().toISOString(),
    documentHashPrefix: docHash.slice(0, 8),
    pageCount,
    detectionsByType,
    riskScore: score,
    severity: riskSeverity(score),
    redactionMode: mode,
    passwordProtected,
    pagesFlattened,
    gocalmaVersion: GOCALMA_VERSION,
  };
}

export function auditTrailToBlob(audit: AuditTrail): Blob {
  return new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' });
}
