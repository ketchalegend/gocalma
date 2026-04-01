const ocrFlag = import.meta.env?.VITE_ENABLE_OCR;

// OCR uses per-page routing by default: each page is classified as needing
// OCR or not based on text coverage and image presence (see pageNeedsOcr in
// ocr-detector.ts). Set VITE_ENABLE_OCR=false to force-disable all OCR.
export const OCR_FORCE_DISABLED = ocrFlag === 'false';

// Kept for backward compatibility — always true unless force-disabled.
export const OCR_ENABLED = !OCR_FORCE_DISABLED;

const faceFlag = import.meta.env?.VITE_ENABLE_FACE_DETECTION;
export const FACE_DETECTION_ENABLED = faceFlag !== 'false';

const sigFlag = import.meta.env?.VITE_ENABLE_SIGNATURE_DETECTION;
export const SIGNATURE_DETECTION_ENABLED = sigFlag !== 'false';
