import type { PipelineConfig, PipelineDiagnostics } from './pipeline';

export type ImageFormat = 'png' | 'jpeg' | 'webp';

export type MetadataCategory =
  | 'exif'
  | 'gps'
  | 'xmp'
  | 'iptc'
  | 'png_chunk'
  | 'c2pa'
  | 'software'
  | 'ai_params'
  | 'icc'
  | 'comment';

export type MetadataRiskLevel = 'high' | 'medium' | 'low' | 'info';

export interface MetadataEntry {
  id: string;
  category: MetadataCategory;
  group: string;
  key: string;
  value: string;
  risk: MetadataRiskLevel;
  removable: boolean;
  byteSize?: number;
  sourceContainer?: string;
  tagId?: number;
}

export interface PngChunkInfo {
  index: number;
  type: string;
  length: number;
  offset: number;
  crcHex: string;
  critical: boolean;
  description: string;
  keyword?: string;
  decodedText?: string;
  rawChunkBytes: Uint8Array;
}

export interface JpegSegmentInfo {
  index: number;
  markerHex: string;
  markerName: string;
  length: number;
  offset: number;
  description: string;
  rawSegmentBytes: Uint8Array;
}

export interface WebpChunkInfo {
  index: number;
  fourCC: string;
  length: number;
  offset: number;
  description: string;
  rawChunkBytes: Uint8Array;
}

export interface AiParamSummary {
  tool: string;
  positivePrompt?: string;
  negativePrompt?: string;
  steps?: string;
  sampler?: string;
  cfgScale?: string;
  seed?: string;
  model?: string;
  modelHash?: string;
  size?: string;
  extra: Record<string, string>;
  rawText: string;
}

export interface C2paClaimInfo {
  source: string;
  claimGenerator?: string;
  digitalSourceType?: string;
  title?: string;
  signer?: string;
  actions: string[];
  assertions: string[];
  rawSnippets: string[];
}

export interface AiSignal {
  id: string;
  title: string;
  category: 'Provenance' | 'AI Parameters' | 'Software' | 'Structural' | 'Pixel Forensics';
  impact: number; // positive = toward AI, negative = toward authentic camera
  direction: 'ai' | 'camera' | 'neutral';
  detail: string;
  evidence: string;
}

export interface AiAssessment {
  likelihoodPercent: number; // 0..100
  confidence: 'High' | 'Medium' | 'Low';
  verdict:
    | 'Confirmed AI Metadata'
    | 'Likely AI-Generated'
    | 'Uncertain / Inconclusive'
    | 'Likely Authentic Capture'
    | 'Camera Metadata Present';
  summary: string;
  signals: AiSignal[];
}

export interface GpsCoordinates {
  latitude: number;
  longitude: number;
  altitude?: number;
  formatted: string;
}

export interface ImageAnalysisResult {
  fileName: string;
  fileSize: number;
  mimeType: string;
  format: ImageFormat;
  width: number;
  height: number;
  hasAlpha: boolean;
  bitDepth?: number;
  colorType?: string;
  orientation?: number;
  gps?: GpsCoordinates;
  entries: MetadataEntry[];
  pngChunks: PngChunkInfo[];
  jpegSegments: JpegSegmentInfo[];
  webpChunks: WebpChunkInfo[];
  aiParams: AiParamSummary[];
  c2paClaims: C2paClaimInfo[];
  xmpRawXml?: string;
  iccProfileName?: string;
  softwareSignatures: string[];
  aiAssessment: AiAssessment;
  metadataByteEstimate: number;
  rawBytes: Uint8Array;
  previewUrl: string;
}

export type CleanMode = 'complete' | 'selective';
export type QualityMode = 'auto' | 'custom';
export type SocialFitMode = 'cover' | 'contain';
export type SocialBackdrop =
  | 'blur'
  | 'dominant'
  | 'custom'
  | 'white'
  | 'black'
  | 'transparent';

export interface SocialSizePreset {
  id: string;
  platform: string;
  label: string;
  width: number;
  height: number;
  ratio: string;
  category: 'native' | 'vertical' | 'square' | 'portrait' | 'landscape' | 'custom';
}

export interface CleanOptions {
  targetFormat: ImageFormat;
  qualityMode: QualityMode;
  quality: number; // 0.60 .. 1.00 for jpeg/webp when qualityMode === 'custom'
  mode: CleanMode;
  keptEntryIds: string[]; // used in selective mode
  keptChunkIndices: number[]; // optional PNG/JPEG/WebP container chunk retention
  flattenBgColor: string; // '#ffffff' or '#000000' when alpha -> jpeg
  sizePresetId: string; // 'original' | preset id | 'custom'
  customWidth: number;
  customHeight: number;
  fitMode: SocialFitMode;
  backdrop: SocialBackdrop;
  backdropCustomColor: string;
  pipeline: PipelineConfig;
}

export interface PixelDiffMetrics {
  totalPixels: number;
  changedPixels: number;
  identicalPercent: number;
  maxChannelDiff: number;
  meanAbsoluteError: number;
  psnrDb: number | null; // null = Infinity (exact bit-identical match)
  diffHeatmapUrl: string;
  amplifiedDiffUrl: string;
}

export interface CleanedResult {
  blob: Blob;
  bytes: Uint8Array;
  objectUrl: string;
  format: ImageFormat;
  fileName: string;
  width: number;
  height: number;
  fileSize: number;
  sizeDeltaBytes: number;
  sizeDeltaPercent: number;
  encodedQuality?: number;
  sizePresetLabel?: string;
  resizedFrom?: { width: number; height: number };
  orientationBaked: boolean;
  alphaFlattened: boolean;
  pixelDiff: PixelDiffMetrics;
  diagnostics?: PipelineDiagnostics;
  verificationAnalysis: ImageAnalysisResult;
  remainingMetadataCount: number;
  removedCount: number;
  keptCount: number;
  verifiedClean: boolean;
}
