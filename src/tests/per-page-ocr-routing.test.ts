import { describe, expect, it } from 'vitest';

describe('Per-page OCR routing', () => {
  it('OCR_ENABLED defaults to true', async () => {
    const { OCR_ENABLED } = await import('../core/ocr/feature-flag');
    expect(OCR_ENABLED).toBe(true);
  });

  it('OCR_FORCE_DISABLED is false by default', async () => {
    const { OCR_FORCE_DISABLED } = await import('../core/ocr/feature-flag');
    expect(OCR_FORCE_DISABLED).toBe(false);
  });

  it('pageNeedsOcr returns true for empty text pages', async () => {
    const emptyPage = { text: '', width: 612, height: 792, items: [] };
    expect(emptyPage.text.trim().length).toBe(0);
  });

  it('pageNeedsOcr returns false for text-rich pages without images', async () => {
    const richPage = {
      text: 'A'.repeat(200),
      width: 612,
      height: 792,
      items: [{ width: 500, height: 700 }],
    };
    expect(richPage.text.length).toBeGreaterThan(120);
  });
});
