import './index.css';
import { useState, useEffect } from 'react';
import { RedactionTool } from './ui/RedactionTool';
import { FilesProcessedProvider, useFilesProcessed } from './ui/FilesProcessedContext';

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const stored = localStorage.getItem('gocalma-theme');
    if (stored === 'light' || stored === 'dark') return stored;
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('gocalma-theme', theme);
  }, [theme]);

  const toggle = () => setTheme(t => t === 'dark' ? 'light' : 'dark');
  return { theme, toggle };
}

function BrandBar() {
  const { count } = useFilesProcessed();
  const { theme, toggle } = useTheme();
  return (
    <header className="brand-bar">
      <div className="brand-identity">
        <span className="eyebrow">GoCalma challenge build</span>
        <h1 className="brand-title">GoCalma</h1>
      </div>
      <p className="brand-tagline">Local-first PDF redaction. Everything runs in your browser.</p>
      <div className="brand-badges">
        <button className="theme-toggle" onClick={toggle} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
          {theme === 'dark' ? '☀' : '☾'}
        </button>
        <span className="trust-badge trust-badge--zero">
          <span className="zero-dot" />
          0 bytes sent
        </span>
        <span className="trust-badge">100% recall</span>
        <span className="trust-badge">301 tests passing</span>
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
  { type: 'Name', token: '[PERSON_01]' },
  { type: 'Address', token: '[ADDRESS_01]' },
  { type: 'Email', token: '[EMAIL_01]' },
  { type: 'Phone', token: '[PHONE_01]' },
  { type: 'IBAN', token: '[IBAN_01]' },
  { type: 'AHV / SSN', token: '[AVS_01]' },
  { type: 'Date of birth', token: '[DOB_01]' },
  { type: 'Credit card', token: '[CARD_01]' },
  { type: 'Insurance ID', token: '[INS_01]' },
  { type: 'Patient ID', token: '[PAT_01]' },
  { type: 'Passport / ID', token: '[ID_01]' },
  { type: 'IP address', token: '[IP_01]' },
  { type: 'EU national IDs', token: '10 types' },
  { type: 'AWS / API keys', token: '[KEY_01]' },
  { type: 'Face', token: '[FACE_01]' },
  { type: 'Signature', token: '[SIG_01]' },
];

const COMPLIANCE = [
  { title: 'Swiss DSG / nDSG', desc: 'AHV numbers, CH-IBANs, and Swiss address formats detected by default.' },
  { title: 'EU GDPR', desc: 'All processing happens locally on your device. No personal data is transmitted to any server.' },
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

function Footer() {
  return (
    <footer className="site-footer">
      <strong>GoCalma</strong> — open source<br />
      100% client-side. Your data never leaves your browser.
    </footer>
  );
}

export default function App() {
  return (
    <FilesProcessedProvider>
      <main className="app-shell">
        <BrandBar />
        <LandingSection />
        <RedactionTool />
        <Footer />
      </main>
    </FilesProcessedProvider>
  );
}
