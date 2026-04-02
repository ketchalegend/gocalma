import { useCallback, useMemo, useRef, useState } from 'react';
import type { Detection, DenyListEntry, ExtractedPdf, KeyFilePayload, PiiType, RedactionMode, RedactionResult } from '../types/domain';
import { extractPdf } from '../core/pdf/extractor';
import { deduplicateMergedDetections, filterByAllowList, PIIDetector } from '../core/pii/detector';
import { createRedactionPackage } from '../core/redaction/service';
import { downloadBlob } from './download';
import { decryptOriginalPdfBytes, matchesRedactedPdf, parseKeyFile } from '../core/security/key-manager';
import { restoreRedactedText } from '../core/redaction/unredact';
import { OCR_FORCE_DISABLED, FACE_DETECTION_ENABLED, SIGNATURE_DETECTION_ENABLED } from '../core/ocr/feature-flag';
import { findPhotoRegions } from '../core/detection/face-detector';
import { findSignatureKeywords, isLikelySignatureRegion } from '../core/detection/signature-detector';
import { detectOcrDetections } from '../core/ocr/ocr-detector';
import { useFilesProcessed } from './FilesProcessedContext';
import { computePrivacyScore } from '../core/redaction/risk-score';
import { BUILTIN_PROFILES } from '../core/profiles/presets';

const detector = new PIIDetector();

type Stage = 'upload' | 'processing' | 'review' | 'download';
type Tab = 'redact' | 'unredact';

const STAGES: Stage[] = ['upload', 'processing', 'review', 'download'];

function formatStageLabel(stage: Stage) {
  switch (stage) {
    case 'upload':
      return 'Upload';
    case 'processing':
      return 'Analyze';
    case 'review':
      return 'Review';
    case 'download':
      return 'Export';
  }
}

function UnredactPanel() {
  const [redactedPdfBytes, setRedactedPdfBytes] = useState<Uint8Array | null>(null);
  const [redactedPdfName, setRedactedPdfName] = useState('');
  const [keyPayload, setKeyPayload] = useState<KeyFilePayload | null>(null);
  const [keyFileName, setKeyFileName] = useState('');
  const [restoredPdfBlob, setRestoredPdfBlob] = useState<Blob | null>(null);
  const [restoreFileName, setRestoreFileName] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [verified, setVerified] = useState<boolean | null>(null);

  function reset() {
    setRedactedPdfBytes(null);
    setRedactedPdfName('');
    setKeyPayload(null);
    setKeyFileName('');
    setRestoredPdfBlob(null);
    setRestoreFileName('');
    setStatus('');
    setError('');
    setVerified(null);
  }

  async function handleRedactedPdf(file: File) {
    setError('');
    setStatus('');
    setVerified(null);
    setRestoredPdfBlob(null);
    setRedactedPdfName(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    setRedactedPdfBytes(bytes);

    if (keyPayload) {
      await verifyAndRestore(keyPayload, bytes);
    } else {
      setStatus('Redacted PDF loaded. Now import the .gocalma key file.');
    }
  }

  async function handleKeyFile(file: File) {
    setError('');
    setStatus('');
    setVerified(null);
    setRestoredPdfBlob(null);
    setKeyFileName(file.name);

    try {
      const payload = await parseKeyFile(file);
      setKeyPayload(payload);

      if (redactedPdfBytes) {
        await verifyAndRestore(payload, redactedPdfBytes);
      } else {
        setStatus('Key file loaded. Now import the redacted PDF.');
      }
    } catch (e) {
      setError(`Invalid key file: ${e instanceof Error ? e.message : 'Parse error'}`);
    }
  }

  async function verifyAndRestore(payload: KeyFilePayload, pdfBytes: Uint8Array) {
    setError('');
    setStatus('Verifying...');

    try {
      const match = await matchesRedactedPdf(payload, pdfBytes);

      if (match === false) {
        setVerified(false);
        setError('This key file does not belong to this redacted PDF. They were created from different documents.');
        setStatus('');
        setRestoredPdfBlob(null);
        return;
      }

      const restoredBytes = await decryptOriginalPdfBytes(payload);
      const stableBytes = Uint8Array.from(restoredBytes);
      setRestoredPdfBlob(new Blob([stableBytes], { type: 'application/pdf' }));
      setRestoreFileName(payload.originalFileName || 'restored.pdf');

      if (match === true) {
        setVerified(true);
        setStatus('Verified: key file matches the redacted PDF. Original document restored successfully.');
      } else {
        setVerified(null);
        setStatus('Original document restored. Note: this key file has no verification hash — cannot confirm it matches the uploaded PDF.');
      }
    } catch (e) {
      setError(`Restoration failed: ${e instanceof Error ? e.message : 'Decryption error'}`);
      setRestoredPdfBlob(null);
    }
  }

  return (
    <div className="workflow-panel unredact-panel">
      <div className="panel-heading">
        <p className="eyebrow">Recovery</p>
        <h3>Restore the original document</h3>
        <p className="panel-intro">
          Import the redacted PDF and its matching encrypted key file. GoCalma verifies the pair before
          exposing the original document.
        </p>
      </div>

      <div className="unredact-inputs">
        <label className="file-input file-input-card">
          <span className="file-input-step">Step 1</span>
          <span className="file-input-title">Import redacted PDF</span>
          <span className="file-input-hint">Use the PDF generated by the redaction workflow.</span>
          <input
            type="file"
            accept="application/pdf"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void handleRedactedPdf(file);
            }}
          />
        </label>
        {redactedPdfName && <small className="file-badge">{redactedPdfName}</small>}

        <label className="file-input file-input-card">
          <span className="file-input-step">Step 2</span>
          <span className="file-input-title">Import `.gocalma` key file</span>
          <span className="file-input-hint">The exported key must belong to the same redacted document.</span>
          <input
            type="file"
            accept="application/json,.gocalma"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void handleKeyFile(file);
            }}
          />
        </label>
        {keyFileName && <small className="file-badge">{keyFileName}</small>}
      </div>

      {status && (
        <p role="status" className={verified === true ? 'success-msg' : 'info-msg'}>
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="error-msg">
          {error}
        </p>
      )}

      <div className="actions">
        <button
          type="button"
          disabled={!restoredPdfBlob || verified === false}
          onClick={() => {
            if (!restoredPdfBlob) return;
            downloadBlob(restoredPdfBlob, restoreFileName.replace(/\.pdf$/i, '_restored.pdf'));
          }}
        >
          Download restored original PDF
        </button>
        <button type="button" onClick={reset} className="secondary-btn">
          Reset
        </button>
      </div>
    </div>
  );
}

export function RedactionTool() {
  const { increment: incrementFilesProcessed } = useFilesProcessed();
  const [activeTab, setActiveTab] = useState<Tab>('redact');
  const [stage, setStage] = useState<Stage>('upload');
  const [pdf, setPdf] = useState<ExtractedPdf | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [detections, setDetections] = useState<Detection[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<RedactionResult | null>(null);
  const [redactedText, setRedactedText] = useState<string[]>([]);
  const [restoredText, setRestoredText] = useState<string[]>([]);
  const [error, setError] = useState<string>('');
  const [warning, setWarning] = useState<string>('');
  const [processingStep, setProcessingStep] = useState<string>('Extracting text from PDF...');
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [showScoreBreakdown, setShowScoreBreakdown] = useState(false);
  const privacyScore = useMemo(() => computePrivacyScore(detections), [detections]);
  const [enableNer, setEnableNer] = useState<boolean>(true);
  const [aggressiveLineMode, setAggressiveLineMode] = useState<boolean>(false);
  const [enableFaceDetection, setEnableFaceDetection] = useState(true);
  const [enableSignatureDetection, setEnableSignatureDetection] = useState(true);
  const [nerModel, setNerModel] = useState<'multilingual-hrl'>('multilingual-hrl');
  const [restorePayload, setRestorePayload] = useState<KeyFilePayload | null>(null);
  const [activeProfile, setActiveProfile] = useState('full-scan');
  const [allowListText, setAllowListText] = useState(() => localStorage.getItem('gocalma:allowList') ?? '');
  const [denyListText, setDenyListText] = useState(() => localStorage.getItem('gocalma:denyList') ?? '');
  const [globalMode, setGlobalMode] = useState<RedactionMode>('mask');
  const [perTypeMode, setPerTypeMode] = useState<Partial<Record<PiiType, RedactionMode>>>({});
  const [showPerType, setShowPerType] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showDetectionOptions, setShowDetectionOptions] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const uploadRef = useRef<HTMLLabelElement>(null);

  const toggleGroup = useCallback((type: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);

  const selectedDetections = useMemo(
    () => detections.filter((detection) => selected.has(detection.id)),
    [detections, selected],
  );
  const selectedCount = selected.size;

  const filteredDetections = useMemo(() => {
    if (!searchFilter) return detections;
    return detections.filter(detection =>
      detection.text.toLowerCase().includes(searchFilter) ||
      detection.type.toLowerCase().includes(searchFilter) ||
      detection.source.toLowerCase().includes(searchFilter) ||
      detection.page.toString().includes(searchFilter)
    );
  }, [detections, searchFilter]);

  const groupedDetections = useMemo(() => {
    const groups = new Map<string, Detection[]>();
    const source = searchFilter ? filteredDetections : detections;
    for (const d of source) {
      const key = d.type;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(d);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [detections, filteredDetections, searchFilter]);

  function resetWorkflow() {
    setStage('upload');
    setPdf(null);
    setFileName('');
    setDetections([]);
    setSelected(new Set());
    setResult(null);
    setRedactedText([]);
    setRestoredText([]);
    setError('');
    setWarning('');
    setRestorePayload(null);
  }

   async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
     let timer: number | undefined;
     const timeoutPromise = new Promise<T>((_, reject) => {
       timer = window.setTimeout(() => reject(new Error(message)), ms);
     });
     try {
       return await Promise.race([promise, timeoutPromise]);
     } finally {
       if (timer) window.clearTimeout(timer);
     }
   }

   async function handleUpload(file: File) {
     setStage('processing');
     setError('');
     setWarning('');
     setFileName(file.name);
     setProcessingStep('Extracting text from PDF...');

     try {
       const extracted = await withTimeout(extractPdf(file), 25000, 'PDF extraction timed out.');
       setProcessingStep('Detecting PII entities...');
       const detectionTimeout = enableNer ? 180000 : 25000;
       const minConfidence = 0.8;
         const parsedAllowList = allowListText.trim() ? allowListText.split('\n').map(s => s.trim()).filter(Boolean) : undefined;
         const parsedDenyList: DenyListEntry[] | undefined = denyListText.trim()
           ? denyListText.split('\n').map(s => s.trim()).filter(Boolean).map(term => ({ term }))
           : undefined;
         let found = await withTimeout(
           detector.detect(extracted, {
             useRegex: true,
             useNER: enableNer,
             requireNER: false,
             minConfidence,
             aggressiveLineMode,
             nerModel,
             useLocalNerService: false,
             allowList: parsedAllowList,
             denyList: parsedDenyList,
           }),
           detectionTimeout,
           'PII detection timed out.',
         );
       if (enableNer) {
         const nerError = detector.getLastNerError();
         if (nerError) {
           setWarning(`NER enrichment unavailable, continuing with regex/context detection only: ${nerError}`);
         } else {
           const modelId = detector.getActiveNerModelId();
           if (modelId) setWarning(`NER loaded locally: ${modelId}`);
         }
       }
       let ocrFound: typeof found = [];
       if (!OCR_FORCE_DISABLED) {
         try {
           ocrFound = await withTimeout(detectOcrDetections(extracted), 120000, 'OCR detection timed out (Tesseract may still be downloading language data — try again).');
         } catch (ocrErr) {
           const msg = ocrErr instanceof Error ? ocrErr.message : String(ocrErr);
           console.error('[OCR] Detection failed:', msg);
           setWarning(`OCR detection failed: ${msg}. Text-based detections still applied.`);
         }
       }

       // For pages with no text layer but OCR text, run the main detection
       // pipeline (regex + NER) on the OCR text so names/emails/phones get found.
       const ocrPagesWithText = extracted.pages.filter(p => p.text.trim().length === 0 && p.ocrText && p.ocrText.trim().length > 0);
       if (ocrPagesWithText.length > 0) {
         setProcessingStep('Running PII detection on OCR text...');
         const ocrExtracted = {
           ...extracted,
           pages: extracted.pages.map(p => {
             if (p.text.trim().length === 0 && p.ocrText && p.ocrText.trim().length > 0) {
               return { ...p, text: p.ocrText };
             }
             return p;
           }),
         };
         try {
           const ocrTextDetections = await detector.detect(ocrExtracted, {
             useRegex: true,
             useNER: enableNer,
             requireNER: false,
             minConfidence,
             aggressiveLineMode,
             nerModel,
             useLocalNerService: false,
             allowList: parsedAllowList,
             denyList: parsedDenyList,
           });
           // Map NER detections back to OCR word bboxes and mark as 'ocr' source
           // so the pixel-level redaction pipeline handles them correctly.
           const ocrMapped: Detection[] = [];
           for (const det of ocrTextDetections) {
             const page = extracted.pages[det.page - 1];
             if (!page?.ocrWords) { ocrMapped.push(det); continue; }
             // Find OCR word(s) matching this detection text
             const detWords = det.text.toLowerCase().split(/\s+/);
             for (const ocrWord of page.ocrWords) {
               if (detWords.some(dw => ocrWord.text.toLowerCase() === dw) ||
                   ocrWord.text.toLowerCase().includes(det.text.toLowerCase()) ||
                   det.text.toLowerCase().includes(ocrWord.text.toLowerCase())) {
                 ocrMapped.push({
                   ...det,
                   bbox: ocrWord.bbox,
                   source: 'ocr',
                 });
               }
             }
           }
           ocrFound = [...ocrFound, ...ocrMapped];
         } catch (err) {
           console.warn('[OCR+NER] Detection on OCR text failed:', err);
         }
       }
       // Visual detection: faces and signatures
      const visualFound: Detection[] = [];
      if ((enableFaceDetection && FACE_DETECTION_ENABLED) || (enableSignatureDetection && SIGNATURE_DETECTION_ENABLED)) {
        setProcessingStep('Running visual detection (faces/signatures)...');
        try {
          const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
          const doc = await getDocument({ data: Uint8Array.from(extracted.bytes) }).promise;

          for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
            const pdfPage = await doc.getPage(pageNum);
            const viewport = pdfPage.getViewport({ scale: 2 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;
            await pdfPage.render({ canvas, viewport, canvasContext: ctx }).promise;

            const unscaledVp = pdfPage.getViewport({ scale: 1 });
            const pageWidth = unscaledVp.width;
            const pageHeight = unscaledVp.height;
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

            if (enableFaceDetection && FACE_DETECTION_ENABLED) {
              const photoRegions = findPhotoRegions(imageData.data, canvas.width, canvas.height);
              for (const region of photoRegions) {
                const xScale = pageWidth / canvas.width;
                const yScale = pageHeight / canvas.height;
                visualFound.push({
                  id: `face-${pageNum}-${region.x}-${region.y}`,
                  type: 'FACE',
                  text: '[Photo/Face detected]',
                  page: pageNum,
                  bbox: {
                    x: region.x * xScale,
                    y: pageHeight - (region.y + region.height) * yScale,
                    width: region.width * xScale,
                    height: region.height * yScale,
                  },
                  confidence: 0.75,
                  source: 'visual',
                  explain: 'Photo region detected via skin-tone pixel analysis',
                });
              }
            }

            if (enableSignatureDetection && SIGNATURE_DETECTION_ENABLED) {
              const pageText = extracted.pages[pageNum - 1]?.text ?? '';
              const sigKeywords = findSignatureKeywords(pageText);
              if (sigKeywords.length > 0) {
                const sigRegionY = Math.floor(canvas.height * 0.6);
                const sigRegionH = canvas.height - sigRegionY;
                const sigData = ctx.getImageData(0, sigRegionY, canvas.width, sigRegionH);
                if (isLikelySignatureRegion(sigData.data, canvas.width, sigRegionH)) {
                  const yScale = pageHeight / canvas.height;
                  visualFound.push({
                    id: `sig-${pageNum}`,
                    type: 'SIGNATURE',
                    text: '[Signature detected]',
                    page: pageNum,
                    bbox: {
                      x: 0,
                      y: pageHeight - (sigRegionY + sigRegionH) * yScale,
                      width: pageWidth,
                      height: sigRegionH * yScale,
                    },
                    confidence: 0.7,
                    source: 'visual',
                    explain: `Signature keyword "${sigKeywords[0].keyword}" found + ink density match`,
                  });
                }
              }
            }
          }
        } catch (visualErr) {
          console.warn('[Visual] Detection failed:', visualErr);
        }
      }
       const deduped = deduplicateMergedDetections([...found, ...ocrFound, ...visualFound]);
       const merged = filterByAllowList(deduped, parsedAllowList);

       incrementFilesProcessed();
       setPdf(extracted);
       setDetections(merged);
       setSelected(new Set(merged.map((entry) => entry.id)));
       setStage('review');
     } catch (uploadError) {
       const message = uploadError instanceof Error ? uploadError.message : 'Unknown processing error';
       setError(`Processing failed: ${message}`);
       setStage('upload');
     }
   }
  async function handleGenerate() {
    if (!pdf) return;
    setStage('processing');
    setError('');

    try {
      const activePerType = Object.keys(perTypeMode).length > 0 ? perTypeMode : undefined;
      const nextResult = await withTimeout(
        createRedactionPackage(pdf, selectedDetections, { mode: globalMode, perTypeMode: activePerType }),
        30000,
        'PDF redaction timed out.',
      );
      setResult(nextResult);
      setRedactedText(nextResult.redactedTextByPage);
      setRestoredText([]);
      setStage('download');
    } catch (generationError) {
      const message = generationError instanceof Error ? generationError.message : 'Unknown redaction error';
      setError(`Redaction failed: ${message}`);
      setStage('review');
    }
  }

  async function handleInlineRestore(file: File) {
    try {
      const payload = await parseKeyFile(file);
      setRestorePayload(payload);
      if (result) {
        const restored = await restoreRedactedText(result.redactedTextByPage, payload);
        setRestoredText(restored);
      }
    } catch {
      setRestoredText([]);
      setRestorePayload(null);
    }
  }

  return (
    <section className="workflow-shell">
       <nav className="tab-nav">
         <button
           type="button"
           className={activeTab === 'redact' ? 'tab-active' : ''}
           onClick={() => setActiveTab('redact')}
         >
           Redact Document
         </button>
         <button
           type="button"
           className={activeTab === 'unredact' ? 'tab-active' : ''}
           onClick={() => setActiveTab('unredact')}
         >
           Restore Document
         </button>
       </nav>

      {activeTab === 'unredact' && <UnredactPanel />}

      {activeTab === 'redact' && (
        <div className="workflow-grid">
          <aside className="workflow-sidebar">
            <div className="workflow-panel workflow-steps">
              <p className="eyebrow">Workflow</p>
              <h2>Redaction control room</h2>
              <p className="panel-intro">
                High-recall local detection for standard PDFs, scanned documents, and phone-captured inputs,
                with review before export.
              </p>

              <ol className="stage-list">
                {STAGES.map((item, index) => {
                  const currentIndex = STAGES.indexOf(stage);
                  const itemIndex = STAGES.indexOf(item);
                  const state =
                    itemIndex === currentIndex ? 'current' : itemIndex < currentIndex ? 'done' : 'upcoming';

                  return (
                    <li key={item} className={`stage-item stage-${state}`}>
                      <span className="stage-index">{`0${index + 1}`}</span>
                      <div>
                        <strong>{formatStageLabel(item)}</strong>
                        <p>
                          {item === 'upload' && 'Bring in the source PDF and choose detection depth.'}
                          {item === 'processing' && 'Text extraction, detection, and OCR for scanned files run locally.'}
                          {item === 'review' && 'Curate the final set of entities before redaction.'}
                          {item === 'download' && 'Export the redacted PDF and encrypted recovery key.'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="workflow-panel workflow-meta">
              <div className="meta-row">
                <span>OCR</span>
                <strong>{!OCR_FORCE_DISABLED ? 'Local scanned-doc support on' : 'Forced off'}</strong>
              </div>
              <div className="meta-row">
                <span>Selected entities</span>
                <strong>{selectedCount}</strong>
              </div>
              <div className="meta-row">
                <span>Current file</span>
                <strong>{fileName || 'No file loaded'}</strong>
              </div>
            </div>
          </aside>

          <div className="workflow-main">
            <div className="workflow-panel">
              <div className="panel-heading">
                <p className="eyebrow">Redaction</p>
                <h3>Build a reversible safe copy</h3>
                <p className="panel-intro">
                  Keep the document on-device, review every candidate, and export a redacted PDF with its
                  encrypted recovery key.
                </p>
              </div>

              {stage === 'upload' && (
                <div className="upload-layout">
                  <label
                    ref={uploadRef}
                    className={`file-input upload-dropzone${isDragOver ? ' drag-over' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file && file.type === 'application/pdf') void handleUpload(file);
                    }}
                  >
                    <svg className="upload-icon" width="48" height="48" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M12 16V4m0 0L8 8m4-4l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      <path d="M20 16v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <span className="upload-title">Drop a PDF here or click to browse</span>
                    <span className="upload-hint">
                      Supports text PDFs, scanned documents, and phone captures
                    </span>
                    <input
                      type="file"
                      accept="application/pdf"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        if (file) void handleUpload(file);
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    className="options-toggle"
                    onClick={() => setShowDetectionOptions(!showDetectionOptions)}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                    Detection options
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className={showDetectionOptions ? 'chevron-open' : ''}>
                      <path d="M3 5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>

                  {showDetectionOptions && (
                    <div className="options-panel">
                      <div className="option-grid">
                        <label className="toggle-card">
                          <input
                            type="checkbox"
                            checked={enableNer}
                            onChange={(event) => setEnableNer(event.currentTarget.checked)}
                          />
                          <div>
                            <strong>NER enrichment</strong>
                            <p>Second-pass detection via local ML model. First run downloads ~97MB.</p>
                          </div>
                        </label>
                        {enableNer && (
                          <label className="file-input control-stack">
                            <span className="control-label">NER model</span>
                            <select
                              value={nerModel}
                              onChange={(event) => setNerModel(event.currentTarget.value as 'multilingual-hrl')}
                            >
                              <option value="multilingual-hrl">Xenova/bert-base-multilingual-cased-ner-hrl (local)</option>
                            </select>
                          </label>
                        )}
                        <label className="toggle-card">
                          <input
                            type="checkbox"
                            checked={aggressiveLineMode}
                            onChange={(event) => setAggressiveLineMode(event.currentTarget.checked)}
                          />
                          <div>
                            <strong>Aggressive privacy mode</strong>
                            <p>Expand redaction to full lines containing any detected PII.</p>
                          </div>
                        </label>
                        <label className="toggle-card">
                          <input
                            type="checkbox"
                            checked={enableFaceDetection}
                            onChange={(event) => setEnableFaceDetection(event.currentTarget.checked)}
                          />
                          <div>
                            <strong>Face/photo detection</strong>
                            <p>Detect and redact photographs that may contain faces.</p>
                          </div>
                        </label>
                        <label className="toggle-card">
                          <input
                            type="checkbox"
                            checked={enableSignatureDetection}
                            onChange={(event) => setEnableSignatureDetection(event.currentTarget.checked)}
                          />
                          <div>
                            <strong>Signature detection</strong>
                            <p>Detect handwritten signatures near signature fields.</p>
                          </div>
                        </label>
                      </div>
                      <div className="allow-deny-grid">
                        <label className="file-input control-stack">
                          <span className="control-label">Always redact (deny list)</span>
                          <textarea
                            rows={3}
                            placeholder={"One term per line, e.g.:\nMartin M\u00fcller\nABC-12345"}
                            value={denyListText}
                            onChange={(e) => { setDenyListText(e.target.value); localStorage.setItem('gocalma:denyList', e.target.value); }}
                            className="list-textarea"
                          />
                          <span className="field-hint">Force-detect these terms even if auto-detection misses them.</span>
                        </label>
                        <label className="file-input control-stack">
                          <span className="control-label">Never redact (allow list)</span>
                          <textarea
                            rows={3}
                            placeholder={"One term per line, e.g.:\nAcme Corporation\nPublic Info"}
                            value={allowListText}
                            onChange={(e) => { setAllowListText(e.target.value); localStorage.setItem('gocalma:allowList', e.target.value); }}
                            className="list-textarea"
                          />
                          <span className="field-hint">Ignore these terms, they will not be flagged as PII.</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

               {stage === 'processing' && (
                 <div className="processing-state">
                   <div className="pulse-dot" aria-hidden="true" />
                   <div>
                     <strong>Processing document locally</strong>
                     <p>{processingStep}</p>
                   </div>
                 </div>
               )}
              {error && (
                <p role="alert" className="error-msg">
                  {error}
                </p>
              )}
              {warning && (
                <p role="status" className="info-msg">
                  {warning}
                </p>
              )}

               {stage === 'review' && (
                 <>
                   {/* Review controls */}
                   <div className="review-controls">
                     <div className="review-control-row">
                       <label htmlFor="profile-select" className="control-label-inline">Compliance profile</label>
                       <select
                         id="profile-select"
                         className="review-select"
                         value={activeProfile}
                         onChange={(e) => {
                           setActiveProfile(e.target.value);
                           const profile = BUILTIN_PROFILES.find(p => p.id === e.target.value);
                           if (profile && profile.enabledTypes.length > 0) {
                             const enabledSet = new Set(profile.enabledTypes);
                             setSelected(new Set(detections.filter(d => enabledSet.has(d.type)).map(d => d.id)));
                           } else {
                             setSelected(new Set(detections.map(d => d.id)));
                           }
                           if (profile) {
                             setGlobalMode(profile.defaultMode);
                             setPerTypeMode(profile.perTypeMode ?? {});
                           }
                         }}
                       >
                         {BUILTIN_PROFILES.map(p => (
                           <option key={p.id} value={p.id}>{p.name} — {p.description}</option>
                         ))}
                       </select>
                     </div>
                     <div className="review-control-row">
                       <label htmlFor="mode-select" className="control-label-inline">Redaction mode</label>
                       <select
                         id="mode-select"
                         className="review-select"
                         value={globalMode}
                         onChange={(e) => setGlobalMode(e.target.value as RedactionMode)}
                       >
                         <option value="redact">Redact — black box + token</option>
                         <option value="mask">Mask — J**** S****</option>
                         <option value="hash">Hash — ########</option>
                         <option value="highlight">Highlight — mark only</option>
                         <option value="synthesize">Synthesize — fake data</option>
                       </select>
                       <button
                         type="button"
                         className="secondary-btn btn-sm"
                         onClick={() => setShowPerType(!showPerType)}
                       >
                         {showPerType ? 'Hide overrides' : 'Per-type overrides'}
                       </button>
                     </div>
                   </div>

                   {showPerType && (() => {
                     const detectedTypes = [...new Set(detections.map(d => d.type))].sort();
                     return (
                       <div className="type-overrides-grid">
                         {detectedTypes.map(type => (
                           <div key={type} className="type-override-row">
                             <span className="type-override-label">{type.replace(/_/g, ' ')}</span>
                             <select
                               className="review-select review-select-sm"
                               value={perTypeMode[type] ?? ''}
                               onChange={(e) => {
                                 setPerTypeMode(prev => {
                                   const next = { ...prev };
                                   if (e.target.value === '') { delete next[type]; } else { next[type] = e.target.value as RedactionMode; }
                                   return next;
                                 });
                               }}
                             >
                               <option value="">Default ({globalMode})</option>
                               <option value="redact">Redact</option>
                               <option value="mask">Mask</option>
                               <option value="hash">Hash</option>
                               <option value="highlight">Highlight</option>
                               <option value="synthesize">Synthesize</option>
                             </select>
                           </div>
                         ))}
                       </div>
                     );
                   })()}

                   {/* Privacy score badge — dark theme */}
                   {detections.length > 0 && (
                     <button
                       type="button"
                       className={`privacy-badge privacy-badge-${privacyScore.level}`}
                       onClick={() => setShowScoreBreakdown(v => !v)}
                     >
                       <span className="privacy-badge-score">{privacyScore.score}</span>
                       <div className="privacy-badge-info">
                         <span className="privacy-badge-level">Privacy Risk: {privacyScore.level}</span>
                         <span className="privacy-badge-detail">
                           {detections.length} PII candidates detected. Click to {showScoreBreakdown ? 'hide' : 'show'} breakdown.
                         </span>
                       </div>
                     </button>
                   )}
                   {showScoreBreakdown && detections.length > 0 && (
                     <div className="score-breakdown">
                       <div className="score-breakdown-title">Detection breakdown</div>
                       {Object.entries(privacyScore.breakdown.byType)
                         .sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
                         .map(([type, count]) => (
                           <div key={type} className="score-breakdown-row">
                             <span>{type.replace(/_/g, ' ')}</span>
                             <span className="score-breakdown-count">{count}</span>
                           </div>
                         ))}
                       <div className="score-breakdown-footer">
                         Confidence: {privacyScore.breakdown.byConfidence.high} high,{' '}
                         {privacyScore.breakdown.byConfidence.medium} medium,{' '}
                         {privacyScore.breakdown.byConfidence.low} low
                       </div>
                     </div>
                   )}

                   {/* Detection results — grouped table */}
                   <div className="review-header">
                     <div>
                       <h3>Review detections</h3>
                       <p>{detections.length} candidates found. {selectedCount} selected for redaction.</p>
                     </div>
                     <div className="actions">
                       <button
                         type="button"
                         onClick={() => setSelected(new Set(detections.map((entry) => entry.id)))}
                       >
                         Select all
                       </button>
                       <button type="button" className="secondary-btn" onClick={() => setSelected(new Set())}>
                         Select none
                       </button>
                     </div>
                   </div>

                   <div className="file-input control-stack detection-filter">
                     <span className="control-label">Filter detections</span>
                     <input
                       type="text"
                       placeholder="Search by text, type, or source..."
                       onChange={(e) => setSearchFilter(e.target.value.toLowerCase())}
                     />
                   </div>

                   {detections.length === 0 ? (
                     <div className="empty-state">
                       <svg width="48" height="48" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                         <path d="M9 12l2 2 4-4" stroke="var(--ok)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                         <circle cx="12" cy="12" r="10" stroke="var(--ok)" strokeWidth="1.5"/>
                       </svg>
                       <strong>No PII detected in this document</strong>
                       <p>Your file appears clean. You can still export a metadata-scrubbed copy for added safety.</p>
                       <div className="actions">
                         <button type="button" onClick={() => void handleGenerate()}>
                           Export clean copy
                         </button>
                         <button type="button" className="secondary-btn" onClick={resetWorkflow}>
                           Re-run with different settings
                         </button>
                       </div>
                     </div>
                   ) : (
                     <div className="detection-table">
                       {groupedDetections.map(([type, items]) => {
                         const isCollapsed = collapsedGroups.has(type);
                         const groupIds = items.map(d => d.id);
                         const allSelected = groupIds.every(id => selected.has(id));
                         return (
                           <div key={type} className="detection-group">
                             <div className="detection-group-header" role="group">
                               <button
                                 type="button"
                                 className="detection-group-toggle"
                                 onClick={() => toggleGroup(type)}
                                 aria-expanded={!isCollapsed}
                               >
                                 <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className={isCollapsed ? '' : 'chevron-open'}>
                                   <path d="M3 5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                 </svg>
                                 <span className="detection-group-type">{type.replace(/_/g, ' ')}</span>
                                 <span className="detection-group-count">{items.length}</span>
                               </button>
                               <span
                                 role="button"
                                 tabIndex={0}
                                 className={`btn-link${allSelected ? ' active' : ''}`}
                                 onClick={() => {
                                   setSelected(prev => {
                                     const next = new Set(prev);
                                     if (allSelected) groupIds.forEach(id => next.delete(id));
                                     else groupIds.forEach(id => next.add(id));
                                     return next;
                                   });
                                 }}
                                 onKeyDown={(e) => {
                                   if (e.key === 'Enter' || e.key === ' ') {
                                     e.preventDefault();
                                     setSelected(prev => {
                                       const next = new Set(prev);
                                       if (allSelected) groupIds.forEach(id => next.delete(id));
                                       else groupIds.forEach(id => next.add(id));
                                       return next;
                                     });
                                   }
                                 }}
                               >
                                 {allSelected ? 'Deselect all' : 'Select all'}
                               </span>
                             </div>
                             {!isCollapsed && (
                               <div className="detection-group-items">
                                 {items.map((detection, idx) => (
                                   <label
                                     key={detection.id}
                                     htmlFor={`det-${detection.id}`}
                                     className={`detection-row${idx % 2 === 1 ? ' detection-row-alt' : ''}`}
                                   >
                                     <input
                                       id={`det-${detection.id}`}
                                       type="checkbox"
                                       checked={selected.has(detection.id)}
                                       onChange={(event) => {
                                         const isChecked = event.target.checked;
                                         setSelected((current) => {
                                           const next = new Set(current);
                                           if (isChecked) next.add(detection.id);
                                           else next.delete(detection.id);
                                           return next;
                                         });
                                       }}
                                     />
                                     <span className="detection-row-text">{detection.text}</span>
                                     <span className={`confidence-pill confidence-${detection.confidence >= 0.9 ? 'high' : detection.confidence >= 0.75 ? 'mid' : 'low'}`}>
                                       {detection.confidence.toFixed(2)}
                                     </span>
                                     <span className="detection-row-meta">p.{detection.page}</span>
                                     <span className="detection-row-source">{detection.source}</span>
                                     {detection.explain && (
                                       <span className="detection-row-explain" title={detection.explain}>?</span>
                                     )}
                                   </label>
                                 ))}
                               </div>
                             )}
                           </div>
                         );
                       })}
                     </div>
                   )}

                   {detections.length > 0 && (
                     <div className="actions">
                       <button type="button" onClick={() => void handleGenerate()}>
                         Generate redacted outputs
                       </button>
                     </div>
                   )}
                 </>
               )}

              {stage === 'download' && result && (
                <>
                  <div className="review-header">
                    <div>
                      <h3>Download outputs</h3>
                      <p>Download the sanitized PDF and keep the encrypted key so the original can be restored later.</p>
                    </div>
                  </div>
                  <div className="actions">
                    <button
                      type="button"
                      onClick={() => downloadBlob(result.redactedPdfBlob, fileName.replace(/\.pdf$/i, '_redacted.pdf'))}
                    >
                      Download redacted PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBlob(result.encryptedKeyBlob, fileName.replace(/\.pdf$/i, '.gocalma'))}
                    >
                      Download key file
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={resetWorkflow}
                    >
                      Redact another PDF
                    </button>
                  </div>

                  <details>
                    <summary>Text comparison: redacted vs restored</summary>
                    <label className="file-input control-stack">
                      <span className="control-label">Preview restoration with `.gocalma` key</span>
                      <input
                        type="file"
                        accept="application/json,.gocalma"
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          if (file) void handleInlineRestore(file);
                        }}
                      />
                    </label>
                    {restorePayload && <p className="file-badge">Loaded key: {restorePayload.originalFileName}</p>}
                    <div className="text-panels">
                      <article>
                        <h5>Redacted text</h5>
                        {redactedText.map((page, index) => (
                          <pre key={`redacted-${index + 1}`}>Page {index + 1}{'\n'}{page}</pre>
                        ))}
                      </article>
                      <article>
                        <h5>Restored text</h5>
                        {restoredText.length === 0 ? (
                          <p>Import a key file to preview restoration.</p>
                        ) : (
                          restoredText.map((page, index) => (
                            <pre key={`restored-${index + 1}`}>Page {index + 1}{'\n'}{page}</pre>
                          ))
                        )}
                      </article>
                    </div>
                  </details>
                </>
              )}
             </div>
           </div>
         </div>
       )}
     </section>
   );
}
