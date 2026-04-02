import { describe, expect, it } from 'vitest';
import { getPreferredExecutionProviders, isWebGpuAvailable } from '../core/detection/webgpu';

describe('WebGPU utilities', () => {
  it('isWebGpuAvailable returns boolean', () => {
    expect(typeof isWebGpuAvailable()).toBe('boolean');
  });

  it('returns false in jsdom (no navigator.gpu)', () => {
    expect(isWebGpuAvailable()).toBe(false);
  });

  it('getPreferredExecutionProviders always includes wasm as fallback', () => {
    const providers = getPreferredExecutionProviders();
    expect(providers).toContain('wasm');
    expect(providers[providers.length - 1]).toBe('wasm');
  });

  it('getPreferredExecutionProviders returns wasm-only when WebGPU unavailable', () => {
    expect(getPreferredExecutionProviders()).toEqual(['wasm']);
  });
});
