import './index.css';
import { RedactionTool } from './ui/RedactionTool';
import { FilesProcessedProvider, useFilesProcessed } from './ui/FilesProcessedContext';

function BrandBar() {
  const { count } = useFilesProcessed();
  return (
    <header className="brand-bar">
      <div className="brand-identity">
        <span className="eyebrow">GoCalma challenge build</span>
        <h1 className="brand-title">GoCalma</h1>
      </div>
      <p className="brand-tagline">Local-first PDF redaction. Everything runs in your browser.</p>
      <div className="brand-badges">
        <span className="trust-badge trust-badge--zero">
          <span className="zero-dot" />
          0 bytes sent to any server
        </span>
        <span className="trust-badge">100% recall</span>
        <span className="trust-badge">0 production CVEs</span>
        <span className="trust-badge">AES-GCM encrypted</span>
        {count > 0 && (
          <span className="trust-badge">
            {count} file{count !== 1 ? 's' : ''} processed
          </span>
        )}
      </div>
    </header>
  );
}

const STEPS = [
  { num: '01', title: 'Upload', desc: 'Drop a PDF. Text extraction, OCR, and NER all run locally in your browser. No upload, no server.' },
  { num: '02', title: 'Review', desc: '30+ PII types detected with checksum validation. Review every detection before anything is redacted.' },
  { num: '03', title: 'Export', desc: 'Download the redacted PDF plus an encrypted .gocalma key file. Pixel-level redaction removes the text layer entirely.' },
];

const PII_EXAMPLES = [
  { type: 'Full name', token: '[NAME_01]', example: 'Dr. Maria Bernasconi' },
  { type: 'AHV / SSN', token: '[AVS_01]', example: '756.1234.5678.97' },
  { type: 'IBAN', token: '[IBAN_01]', example: 'CH93 0076 2011 ...' },
  { type: 'Email', token: '[EMAIL_01]', example: 'maria@bluewin.ch' },
  { type: 'Phone', token: '[PHONE_01]', example: '+41 79 345 67 89' },
  { type: 'Address', token: '[ADDRESS_01]', example: 'Bahnhofstrasse 42' },
  { type: 'DOB', token: '[DOB_01]', example: '15.03.1987' },
  { type: 'Credit card', token: '[CARD_01]', example: '4532 1234 ****' },
  { type: 'Passport', token: '[PASSPORT_01]', example: 'X12345678' },
  { type: 'Face', token: '[FACE_01]', example: '(visual)' },
];

const COMPLIANCE = [
  { title: 'Swiss DSG / nDSG', desc: 'AHV numbers, CH-IBANs, and Swiss address formats detected by default.' },
  { title: 'EU GDPR', desc: 'No personal data leaves your device. Anonymized data is out of GDPR scope.' },
  { title: 'Healthcare', desc: 'Patient IDs, insurance numbers, and medical identifiers detected and redacted.' },
  { title: 'Financial', desc: 'IBANs with MOD-97 validation, credit cards with Luhn check, account numbers.' },
];

function LandingSection() {
  return (
    <div className="landing-section">
      <section className="how-it-works">
        <div className="section-label">How it works</div>
        <div className="steps-row">
          {STEPS.map(s => (
            <div key={s.num} className="step-card">
              <span className="step-num">{s.num}</span>
              <h3 className="step-title">{s.title}</h3>
              <p className="step-desc">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="detection-preview">
        <div className="section-label">What we detect and protect</div>
        <div className="detect-pills">
          {PII_EXAMPLES.map(p => (
            <div key={p.type} className="detect-pill">
              <span className="pill-type">{p.type}</span>
              <span className="pill-token">{p.token}</span>
            </div>
          ))}
        </div>
        <p className="detect-note">30+ types total including 10 European government IDs with checksum validation. All detection runs locally.</p>
      </section>

      <section className="compliance-row">
        <div className="section-label">Built for compliance</div>
        <div className="compliance-cards">
          {COMPLIANCE.map(c => (
            <div key={c.title} className="compliance-card">
              <h4>{c.title}</h4>
              <p>{c.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="security-bar">
        <div className="sec-item">
          <span className="sec-value">0</span>
          <span className="sec-label">Production CVEs</span>
        </div>
        <div className="sec-item">
          <span className="sec-value">441</span>
          <span className="sec-label">Deps scanned</span>
        </div>
        <div className="sec-item">
          <span className="sec-value">AES-256</span>
          <span className="sec-label">Key encryption</span>
        </div>
        <div className="sec-item">
          <span className="sec-value">Pixel</span>
          <span className="sec-label">Redaction level</span>
        </div>
        <div className="sec-item">
          <span className="sec-value">299</span>
          <span className="sec-label">Tests passing</span>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  return (
    <FilesProcessedProvider>
      <main className="app-shell">
        <BrandBar />
        <LandingSection />
        <RedactionTool />
      </main>
    </FilesProcessedProvider>
  );
}
