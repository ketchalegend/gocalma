# GoCalma – Zusammenfassung der Commits seit 14. März 2026

## Übersicht
Seit dem 14. März 2026 wurden **47 Commits** in das GoCalma-Projekt integriert. Die Änderungen konzentrieren sich auf Dokumentation, UI-Redesign, Marketing, und erweiterte Erkennungs-/Redaktionsfunktionen.

---

## 1. **Dokumentation & Projektmanagement** (7 Commits)
- **2626c37** – Mention E2E-Browser-Tests in Onepager
- **89122d1** – Performance-Benchmark zu README hinzugefügt
- **559d837** – Repository aufgeräumt: interne AI-Scaffolding (AGENTS.md, PROJECT_SKILLS.md) und internal planning docs entfernt; Presentation PDF hinzugefügt
- **37add7c** – Umfassende ARCHITECTURE.md und CONTRIBUTING.md erstellt; kompetitive Forschung aktualisiert
- **103b0de** – Alle Dokumentationen für v0.3.0.0 aktualisiert (100% Recall, 299 Tests)
- **a9f7d4e** – gstack Skill-Routing-Regeln zu CLAUDE.md hinzugefügt
- **3efc93e** – Überarbeitete Onepager und Presentation HTML für Competition

---

## 2. **UI & Frontend Redesigns** (8 Commits)
- **2382376** – Footer mit Open-Source und Client-Seite-Messaging hinzugefügt
- **2039f96** – Workflow-Sidebar Overflow auf mittleren Viewports behoben
- **3223b77** – Responsive Layout für Mobile und Tablet verbessert
- **30996b3** – Detection Pills aktualisiert, Test-Count Badge hinzugefügt
- **199f61f** – Header Badges reduziert (2 statt mehr)
- **fe196a3** – Detection Types von Tabelle zu Inline Pills komprimiert
- **7760e1f** – Marketing Landing Sections (inspiriert von PrivacyLayer): How-it-Works, PII-Typen Tabelle, Compliance Profile Cards, Security Stats
- **2dfcaef** – UI radikal umgestaltet: Industrial Brutalist/CRT-Terminal-Ästhetik (JetBrains Mono, #0A0A0A, Aviation Red, Scanlines-Overlay)

---

## 3. **Security & Audit Highlights** (1 Commit)
- **637d8d4** – Security Audit Highlights zu Landing Page, Onepager, Presentation und README hinzugefügt

---

## 4. **Kern-Erkennung & Redaktion (Phase 1-2)** (15 Commits)

### OCR & Pixel-Level Redaction
- **a54eaf1** – NER-on-OCR Detections zu Tesseract Bboxes gemappt
- **9e2c248** – OCR-Text durch vollständige Detection Pipeline (Regex + NER) für Image-Only PDFs
- **cb91688** – Redaction Mode durch OCR Overlay Path für gescannte PDFs durchthreaded
- **7e2e438** – Redaction Modes, Risk Scoring, Audit Trails, Security Enhancements hinzugefügt
- **7898963** – Pixel-Level Redaction für Text Detections

### Redaction Modes
- **1a6d3ac** – Standard Redaction Mode auf "Mask" gesetzt, Hash Label aktualisiert
- **bda05b5** – Hash Mode zeigt #### Zeichen, Mask nutzt zufällige Initialen
- **105daf2** – Replacement Text auf PDF für Non-Redact Modes rendern
- **671c7eb** – Pixel-Level Redaction respektiert Mode Selection
- **5ae4fc7** – Per-Type Redaction Mode Selection mit UI Controls
- **bd9a7e0** – Per-Type Redaction Mode Support durchgehend Pipeline

### Detection Quality & Filters
- **9868385** – NER Detections vertrauen, Business Context Filter umgehen (≥0.85 Confidence)
- **c00e7e2** – Face/Signature Detection standardmäßig aktiviert, NER False Positives gefiltert
- **5c9d94f** – Allow List matcht OCR-Text ohne Leerzeichen (BEPABEPA = Bepa Bepa)

---

## 5. **Phase 3 & 4: Erweiterte Pipeline-Intelligenz** (14 Commits)

### Face & Signature Detection
- **ec7616f** – Face & Signature Detection mit UI Toggles & Pipeline Wiring
- **0cc4f4c** – Heuristic Signature Detection via Keyword Proximity & Ink Density
- **76375ae** – Canvas-basierte Face/Photo Region Detection
- **b5898b0** – FACE & SIGNATURE PII Typen mit Visual Detection Source

### WebGPU & Acceleration
- **27c0f76** – WebGPU Acceleration für NER mit WASM Fallback

### OCR Routing & Fuzzy Matching
- **9eba52a** – Binary OCR Flag durch Per-Page Routing ersetzt (VITE_ENABLE_OCR=false nur als Notfall-Escape)
- **5a03a46** – Fuzzy Matching (Levenshtein) in Deny-List Detection integriert
- **e281a13** – Levenshtein Distance & Fuzzy Matching für OCR Error Tolerance

### Detection Rules & Validation
- **76af764** – Allow/Deny List UI mit localStorage Persistence
- **7a909ea** – Enhanced OCR Detection, Context-basierte PII Rules, Regression Tests
- **8627e0a** – Proximity-basierte Context Scoring für Confidence Adjustment
- **8e86966** – Compliance Redaction Profiles (Swiss DPA, GDPR, Healthcare, Financial, Tech Secrets)
- **6682226** – US SSN, Passports, Tech Secrets, Country-spezifische Phone Patterns
- **a3b3c5d** – Deutsche Gehaltszettel/Rechnungs-Detection Rules

### Context & Validation Fixes
- **d2bf79b** – CHANGELOG mit US/Tech Patterns und Phone Formats
- **7f73477** – Name Detection erfasst tatsächlichen Namen statt Field Label
- **5bc7fc6** – Version Bump zu v0.2.0.0 (Phase 2 partial)
- **fd63cf4** – Context-Gating Mechanism für Keyword-Proximity Filtering
- **4a4542e** – 10 europäische ID-Validatoren mit Checksum Verification
- **a9f7d4e** – Deutsche Gehaltszettel False Positives eliminiert

### Risk & Privacy Scoring
- **4473a98** – PrivacyScoreBadge zu Review UI hinzugefügt
- **d41fa3c** – 0-100 Privacy Risk Score mit Per-Type Breakdown

### Multi-Pass & Deduplication
- **5f790bb** – Multi-Pass Detection mit Priority-Based Range Locking
- **9bb60b2** – Coordinate Matching mit Sub-Item Position Estimation verbessert

---

## 6. **Bug Fixes & Quality** (10 Commits)
- **4e587bc** – Build Errors (TypeScript Strict Mode Compatibility) behoben
- **7aaca80** – Negative Lookahead zu First Word in Name Context Rule
- **c52f372** – Dark Text Color auf Privacy Score Breakdown
- **8059bed** – Bbox Merging across Multiple Item Locations verhindert
- **65a2d59** – Zero-Bbox Detections in Redaction filtern
- **fa091bb** – Regex Validation Null Handling für Patterns mit baseConfidence wiederhergestellt
- **94efb28** – IBAN MOD-97 als Confidence Booster statt Hard Reject
- **38211ca** – Safe Regex Execution mit Match Limits (ReDoS Prevention)
- **00b1569** – Deny List Pre-Detection hinzugefügt
- **ad649de** – Allow List Post-Filter hinzugefügt
- **847d7d5** – IBAN MOD-97 Checksum Validation hinzugefügt
- **7e2e438** – Text Layer beim Image-Replace korrekt entfernt

---

## 7. **Infrastruktur & Konfiguration** (2 Commits)
- **aed2f78** – Debug Logging hinter DEV Mode für Production Builds gated
- **17c9bdb** – ReadableStream Async Iteration Polyfill für pdfjs-dist v5

---

## 8. **Compliance & Standards** (mehrere commits)
- **8e86966** – 6 Built-In Compliance Profiles: Swiss DSG, GDPR, Healthcare, Financial, Tech Secrets, Full Scan
- **4a4542e** – 10 Europäische ID Validatoren mit Checksummen
- **6682226** – 7 Country-Spezifische Phone Patterns (CH, DE, FR, IT, ES, UK, AT)

---

## Zusammenfassung der Ergebnisse

| Kategorie | Impact |
|-----------|--------|
| **Recall** | 100% auf Core Text-PDF Benchmark |
| **Tests** | 299 Unit Tests in 38 Dateien |
| **PII-Typen** | 20+ Detektionstypen mit Validatoren |
| **Redaction Modes** | 5 Modi (redact, mask, hash, highlight, synthesize) |
| **Compliance** | 6 vordefinierte Profile |
| **Security** | 0 Production CVEs, AES-GCM Encryption, Pixel-Level Redaction |
| **OCR Support** | Per-Page Routing, Pixel-Level Overlay, Fuzzy Matching |
| **Version** | v0.3.0.0 |

---

## Phase-Fortschritt
- ✅ **Phase 1**: Foundation (Regex, Basic Validation)
- ✅ **Phase 2**: Detection Engine (10 EU ID Validators, Context-Gating, Privacy Score)
- ✅ **Phase 3**: Pipeline Intelligence (Per-Page OCR, Compliance Profiles, Per-Type Redaction)
- ✅ **Phase 4**: Advanced Features (Face/Signature Detection, WebGPU Acceleration)
- ✅ **Phase 5**: Next-Gen Features (Alle abgeschlossen)

---

*Dieses Dokument wurde am 2. April 2026 erstellt und fasst alle Commits seit dem 14. März 2026 zusammen.*

