---
description: Git and commit conventions for this project
globs: ["**/*"]
---

# Git Conventions

- Never include "Co-Authored-By: Claude" or any Claude attribution in commits, PRs, or any output.
- Use descriptive commit messages that explain the "why" not the "what".
- Branch prefix `autoresearch/` is for experimental detection improvements.
- Don't commit `.env` files, credentials, or real PII data.
- Don't commit the NER model files or OCR language data (they're downloaded via `npm run setup`).
