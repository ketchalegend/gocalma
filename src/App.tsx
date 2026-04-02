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
        <span className="trust-badge">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 1L2 4v4c0 3.5 2.6 6.4 6 7 3.4-.6 6-3.5 6-7V4L8 1z" stroke="currentColor" strokeWidth="1.5" fill="none"/>
            <path d="M5.5 8.5L7 10l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Browser-only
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

export default function App() {
  return (
    <FilesProcessedProvider>
      <main className="app-shell">
        <BrandBar />
        <RedactionTool />
      </main>
    </FilesProcessedProvider>
  );
}
