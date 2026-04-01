import { useMemo, useState } from 'react';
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
          {verified === true && '\u2705 '}{status}
        </p>
      )}
      {error && (
        <p role="alert" className="error-msg">
          {'\u274C '}{error}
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
  const [enableFaceDetection, setEnableFaceDetection] = useState(false);
  const [enableSignatureDetection, setEnableSignatureDetection] = useState(false);
  const [nerModel, setNerModel] = useState<'multilingual-hrl'>('multilingual-hrl');
  const [restorePayload, setRestorePayload] = useState<KeyFilePayload | null>(null);
  const [activeProfile, setActiveProfile] = useState('full-scan');
  const [allowListText, setAllowListText] = useState(() => localStorage.getItem('gocalma:allowList') ?? '');
  const [denyListText, setDenyListText] = useState(() => localStorage.getItem('gocalma:denyList') ?? '');
  const [globalMode, setGlobalMode] = useState<RedactionMode>('mask');
  const [perTypeMode, setPerTypeMode] = useState<Partial<Record<PiiType, RedactionMode>>>({});
  const [showPerType, setShowPerType] = useState(false);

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
         const found = await withTimeout(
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
           console.log(`[OCR] Detected ${ocrFound.length} OCR-based PII items`);
         } catch (ocrErr) {
           const msg = ocrErr instanceof Error ? ocrErr.message : String(ocrErr);
           console.error('[OCR] Detection failed:', msg);
           setWarning(`OCR detection failed: ${msg}. Text-based detections still applied.`);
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
                  <label className="file-input file-input-card upload-dropzone">
                    <span className="file-input-step">Start here</span>
                    <span className="file-input-title">Upload a source PDF</span>
                    <span className="file-input-hint">
                      Works with text PDFs and can also process scanned or phone-captured PDFs locally.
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

                   <div className="option-grid">
                     <label className="toggle-card">
                       <input
                         type="checkbox"
                         checked={enableNer}
                         onChange={(event) => setEnableNer(event.currentTarget.checked)}
                       />
                       <div>
                         <strong>NER enrichment</strong>
                         <p>Runs after regex/context detection for a second pass. First local run may download a model.</p>
                       </div>
                     </label>
                      {enableNer && (
                        <label className="file-input control-stack">
                          <span className="control-label">NER model</span>
                          <select
                            value={nerModel}
                            onChange={(event) => setNerModel(event.currentTarget.value as 'multilingual-hrl')}
                          >
                            <option value="multilingual-hrl">Xenova/bert-base-multilingual-cased-ner-hrl (local /models)</option>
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
                   <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '1rem' }}>
                     <label className="file-input control-stack">
                       <span className="control-label">Always redact (deny list)</span>
                       <textarea
                         rows={3}
                         placeholder={"One term per line, e.g.:\nMartin Müller\nABC-12345"}
                         value={denyListText}
                         onChange={(e) => { setDenyListText(e.target.value); localStorage.setItem('gocalma:denyList', e.target.value); }}
                         style={{ resize: 'vertical', minHeight: '3.5rem', fontFamily: 'inherit', fontSize: '0.85rem' }}
                       />
                       <span style={{ fontSize: '0.7rem', color: '#888' }}>Force-detect these terms even if auto-detection misses them.</span>
                     </label>
                     <label className="file-input control-stack">
                       <span className="control-label">Never redact (allow list)</span>
                       <textarea
                         rows={3}
                         placeholder={"One term per line, e.g.:\nAcme Corporation\nPublic Info"}
                         value={allowListText}
                         onChange={(e) => { setAllowListText(e.target.value); localStorage.setItem('gocalma:allowList', e.target.value); }}
                         style={{ resize: 'vertical', minHeight: '3.5rem', fontFamily: 'inherit', fontSize: '0.85rem' }}
                       />
                       <span style={{ fontSize: '0.7rem', color: '#888' }}>Ignore these terms — they won't be flagged as PII.</span>
                     </label>
                   </div>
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
                   <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
                     <label htmlFor="profile-select" style={{ fontWeight: 600, fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
                       Compliance profile
                     </label>
                     <select
                       id="profile-select"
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
                       style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', border: '1px solid #555', background: '#1a1a1a', color: '#e0e0e0', fontSize: '0.85rem' }}
                     >
                       {BUILTIN_PROFILES.map(p => (
                         <option key={p.id} value={p.id}>{p.name} — {p.description}</option>
                       ))}
                     </select>
                   </div>
                   <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
                     <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                       <label htmlFor="mode-select" style={{ fontWeight: 600, fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
                         Redaction mode
                       </label>
                       <select
                         id="mode-select"
                         value={globalMode}
                         onChange={(e) => setGlobalMode(e.target.value as RedactionMode)}
                         style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #555', background: '#1a1a1a', color: '#e0e0e0', fontSize: '0.85rem' }}
                       >
                         <option value="redact">Redact — black box + token</option>
                         <option value="mask">Mask — J**** S****</option>
                         <option value="hash">Hash — ########</option>
                         <option value="highlight">Highlight — mark only</option>
                         <option value="synthesize">Synthesize — fake data</option>
                       </select>
                     </div>
                     <button
                       type="button"
                       className="secondary-btn"
                       onClick={() => setShowPerType(!showPerType)}
                       style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
                     >
                       {showPerType ? 'Hide' : 'Per-type overrides'}
                     </button>
                   </div>
                   {showPerType && (() => {
                     const detectedTypes = [...new Set(detections.map(d => d.type))].sort();
                     return (
                       <div style={{
                         display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.5rem',
                         marginBottom: '1rem', padding: '0.75rem', borderRadius: '8px',
                         background: 'rgba(255,255,255,0.03)', border: '1px solid #333',
                       }}>
                         {detectedTypes.map(type => (
                           <div key={type} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                             <span style={{ fontSize: '0.8rem', minWidth: '120px', color: '#ccc' }}>{type.replace(/_/g, ' ')}</span>
                             <select
                               value={perTypeMode[type] ?? ''}
                               onChange={(e) => {
                                 setPerTypeMode(prev => {
                                   const next = { ...prev };
                                   if (e.target.value === '') { delete next[type]; } else { next[type] = e.target.value as RedactionMode; }
                                   return next;
                                 });
                               }}
                               style={{ flex: 1, padding: '0.3rem', borderRadius: '4px', border: '1px solid #555', background: '#1a1a1a', color: '#e0e0e0', fontSize: '0.8rem' }}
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
                   {detections.length > 0 && (
                     <div className="privacy-score-badge" style={{
                       display: 'flex', alignItems: 'center', gap: '0.75rem',
                       padding: '0.75rem 1rem', marginBottom: '1rem',
                       borderRadius: '8px', cursor: 'pointer',
                       background: privacyScore.level === 'clean' ? '#e8f5e9' :
                         privacyScore.level === 'low' ? '#e3f2fd' :
                         privacyScore.level === 'medium' ? '#fff3e0' :
                         privacyScore.level === 'high' ? '#fbe9e7' : '#ffebee',
                       border: `1px solid ${
                         privacyScore.level === 'clean' ? '#a5d6a7' :
                         privacyScore.level === 'low' ? '#90caf9' :
                         privacyScore.level === 'medium' ? '#ffcc80' :
                         privacyScore.level === 'high' ? '#ef9a9a' : '#e57373'
                       }`,
                     }} onClick={() => setShowScoreBreakdown(v => !v)}>
                      {(() => {
                        const accentColor =
                          privacyScore.level === 'clean' ? '#2e7d32' :
                          privacyScore.level === 'low' ? '#1565c0' :
                          privacyScore.level === 'medium' ? '#e65100' :
                          privacyScore.level === 'high' ? '#c62828' : '#b71c1c';
                        const bodyColor =
                          privacyScore.level === 'medium' ? '#5d4037' : '#3b2f2f';

                        return (
                          <>
                       <span style={{
                         fontSize: '1.5rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                         color: accentColor,
                       }}>{privacyScore.score}</span>
                       <div style={{ flex: 1 }}>
                         <div style={{
                           fontWeight: 700,
                           textTransform: 'uppercase',
                           fontSize: '0.75rem',
                           letterSpacing: '0.05em',
                           color: accentColor,
                         }}>
                           Privacy Risk: {privacyScore.level}
                         </div>
                         <div style={{ fontSize: '0.8rem', color: bodyColor, marginTop: '2px' }}>
                           {detections.length} PII candidates detected. Click to {showScoreBreakdown ? 'hide' : 'show'} breakdown.
                         </div>
                       </div>
                          </>
                        );
                      })()}
                     </div>
                   )}
                   {showScoreBreakdown && detections.length > 0 && (
                     <div style={{
                       padding: '0.5rem 1rem', marginBottom: '1rem',
                       background: '#f5f5f5', borderRadius: '6px', fontSize: '0.85rem',
                       color: '#222',
                     }}>
                       <div style={{ fontWeight: 600, marginBottom: '0.25rem', color: '#222' }}>Detection breakdown</div>
                       {Object.entries(privacyScore.breakdown.byType)
                         .sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
                         .map(([type, count]) => (
                           <div key={type} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                             <span>{type.replace(/_/g, ' ')}</span>
                             <span style={{ fontWeight: 600 }}>{count}</span>
                           </div>
                         ))}
                       <div style={{ marginTop: '0.5rem', borderTop: '1px solid #ddd', paddingTop: '0.25rem', color: '#888' }}>
                         Confidence: {privacyScore.breakdown.byConfidence.high} high,{' '}
                         {privacyScore.breakdown.byConfidence.medium} medium,{' '}
                         {privacyScore.breakdown.byConfidence.low} low
                       </div>
                     </div>
                   )}
                   <div className="review-header">
                     <div>
                       <h3>Review detections</h3>
                       <p>{detections.length} candidates found. {selectedCount} currently selected for redaction before export.</p>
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
                   <div className="file-input control-stack" style={{ margin: '1rem 0' }}>
                     <span className="control-label">Filter detections</span>
                     <input
                       type="text"
                       placeholder="Search by text, type, or source..."
                       className="search-input"
                       onChange={(e) => setSearchFilter(e.target.value.toLowerCase())}
                     />
                   </div>
                   <div className="detection-grid">
                     {filteredDetections.map((detection) => (
                       <div key={detection.id} className="detection-card">
                         <input
                           id={`detection-${detection.id}`}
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
                         <label htmlFor={`detection-${detection.id}`} className="detection-card-body">
                           <div className="detection-topline">
                             <strong>{detection.type}</strong>
                             <span className={`confidence-pill confidence-${detection.confidence >= 0.9 ? 'high' : detection.confidence >= 0.75 ? 'mid' : 'low'}`}>
                               conf {detection.confidence.toFixed(2)}
                             </span>
                           </div>
                           <span className="detection-text">{detection.text}</span>
                           <small>
                             page {detection.page} · {detection.source}
                           </small>
                           {detection.explain && (
                             <div style={{ fontSize: '0.7rem', color: '#888', marginTop: '2px', fontStyle: 'italic' }}>
                               {detection.explain}
                             </div>
                           )}
                         </label>
                       </div>
                     ))}
                   </div>
                   <div className="actions">
                     <button type="button" onClick={() => void handleGenerate()}>
                       Generate redacted outputs
                     </button>
                   </div>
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
