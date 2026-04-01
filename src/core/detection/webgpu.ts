/**
 * Check if WebGPU is available in the current browser.
 */
export function isWebGpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

/**
 * Get the preferred ONNX execution providers in priority order.
 * WebGPU first (if available), with WASM as universal fallback.
 */
export function getPreferredExecutionProviders(): string[] {
  if (isWebGpuAvailable()) {
    return ['webgpu', 'wasm'];
  }
  return ['wasm'];
}
