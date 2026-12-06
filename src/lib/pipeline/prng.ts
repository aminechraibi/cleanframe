import type { PipelineConfig } from '@/src/types/pipeline';

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * Guarantees identical results for the same seed and configuration.
 */
export function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deriveStageSeed(baseSeed: number, stageSalt: number): number {
  let x = (baseSeed ^ stageSalt) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/**
 * Generates zero-mean approximate Gaussian sample using sum-of-uniforms (Irwin-Hall)
 * to avoid trigonometric overhead per pixel while maintaining smooth bell tails.
 */
export function nextApproxGaussian(rand: () => number): number {
  return (rand() + rand() + rand() - 1.5) * 1.1547; // unit variance ~ 1.0
}

export function createDefaultPipelineConfig(): PipelineConfig {
  return {
    masterEnabled: false,
    strictLossless: false,
    metadataCleanEnabled: true,
    preserveEdgesAndText: true,
    useOpenCvIfAvailable: true,
    seed: 20261206,
    subpixelGeo: {
      enabled: false,
      intensity: 20,
    },
    dctPerturb: {
      enabled: false,
      intensity: 25,
    },
    lowAmpNoise: {
      enabled: false,
      intensity: 20,
    },
    adaptiveDither: {
      enabled: false,
      intensity: 20,
    },
  };
}
