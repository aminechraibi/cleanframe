import type { ImageAnalysisResult, ImageFormat } from './metadata';

export interface SubpixelGeoConfig {
  enabled: boolean;
  intensity: number; // 0..100
}

export interface DctPerturbConfig {
  enabled: boolean;
  intensity: number; // 0..100
}

export interface LowAmpNoiseConfig {
  enabled: boolean;
  intensity: number; // 0..100
}

export interface AdaptiveDitherConfig {
  enabled: boolean;
  intensity: number; // 0..100
}

export interface PipelineConfig {
  masterEnabled: boolean;
  strictLossless: boolean;
  metadataCleanEnabled: boolean;
  preserveEdgesAndText: boolean; // protects sharp logos, Arabic calligraphy, and high-contrast strokes
  useOpenCvIfAvailable: boolean;
  seed: number;
  subpixelGeo: SubpixelGeoConfig;
  dctPerturb: DctPerturbConfig;
  lowAmpNoise: LowAmpNoiseConfig;
  adaptiveDither: AdaptiveDitherConfig;
}

export type CompatibilitySeverity = 'error' | 'warning' | 'info';

export interface CompatibilityIssue {
  id: string;
  severity: CompatibilitySeverity;
  title: string;
  detail: string;
  fixLabel?: string;
  applyFix?: (prev: PipelineConfig, targetFormat: ImageFormat) => {
    pipeline: PipelineConfig;
    targetFormat?: ImageFormat;
  };
}

export interface HashDiagnostic {
  originalHex: string;
  processedHex: string;
  hammingDistance: number; // 0..64
  similarityPercent: number; // (64 - dist) / 64 * 100
}

export interface PipelineDiagnostics {
  psnrDb: number | null; // null = Infinity (bit-exact)
  ssim: number; // 0..1
  pHash: HashDiagnostic;
  dHash: HashDiagnostic;
  engineUsed: 'opencv-wasm' | 'typed-array-worker' | 'typed-array-main';
  processingTimeMs: number;
  stagesApplied: string[];
  changedPixelsPercent: number;
  meanAbsoluteError: number;
  maxChannelDiff: number;
}

export interface WorkerProcessInput {
  rgbaBytes: Uint8ClampedArray;
  width: number;
  height: number;
  config: PipelineConfig;
}

export interface WorkerProcessOutput {
  rgbaBytes: Uint8ClampedArray;
  width: number;
  height: number;
  engineUsed: 'opencv-wasm' | 'typed-array-worker' | 'typed-array-main';
  stagesApplied: string[];
  processingTimeMs: number;
}

export type CompatibilityContext = {
  pipeline: PipelineConfig;
  targetFormat: ImageFormat;
  qualityMode: 'auto' | 'custom';
  quality: number;
  analysis: ImageAnalysisResult;
};
