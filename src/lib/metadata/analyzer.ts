import type {
  ImageAnalysisResult,
  ImageFormat,
  JpegSegmentInfo,
  PngChunkInfo,
  WebpChunkInfo,
} from '@/src/types/metadata';
import { detectImageFormat } from './binaryUtils';
import { parsePng } from './pngParser';
import { parseJpeg } from './jpegParser';
import { parseWebp } from './webpParser';
import { computePixelForensicStats, estimateAiLikelihood } from './aiDetector';

export async function decodeImagePixels(
  bytes: Uint8Array,
  mimeType: string
): Promise<{ width: number; height: number; imageData: ImageData; hasTransparentPixels: boolean }> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Browser failed to decode image pixels.'));
      el.src = url;
    });

    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to acquire 2D canvas context.');

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);

    let hasTransparentPixels = false;
    const d = imageData.data;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] < 255) {
        hasTransparentPixels = true;
        break;
      }
    }

    return { width, height, imageData, hasTransparentPixels };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function formatToMime(format: ImageFormat): string {
  if (format === 'png') return 'image/png';
  if (format === 'jpeg') return 'image/jpeg';
  return 'image/webp';
}

export async function analyzeImageBytes(
  bytes: Uint8Array,
  fileName: string,
  mimeTypeHint?: string,
  existingPreviewUrl?: string,
  skipPixelForensics = false
): Promise<ImageAnalysisResult> {
  const detected = detectImageFormat(bytes);
  if (!detected) {
    throw new Error('Unsupported or corrupted file. Please upload a valid PNG, JPEG, or WebP image.');
  }

  const mimeType = formatToMime(detected);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const previewUrl =
    existingPreviewUrl ?? URL.createObjectURL(new Blob([copy], { type: mimeType }));

  let width = 0;
  let height = 0;
  let bitDepth: number | undefined = 8;
  let colorType: string | undefined;
  let hasAlpha = false;
  let orientation: number | undefined;
  let gps;
  let xmpRawXml: string | undefined;
  let iccProfileName: string | undefined;
  let metadataByteEstimate = 0;

  let pngChunks: PngChunkInfo[] = [];
  let jpegSegments: JpegSegmentInfo[] = [];
  let webpChunks: WebpChunkInfo[] = [];
  let entries = [];
  let aiParams = [];
  let c2paClaims = [];
  let softwareSignatures: string[] = [];

  if (detected === 'png') {
    const res = await parsePng(bytes);
    width = res.width;
    height = res.height;
    bitDepth = res.bitDepth;
    colorType = res.colorType;
    hasAlpha = res.hasAlpha;
    pngChunks = res.chunks;
    entries = res.entries;
    aiParams = res.aiParams;
    c2paClaims = res.c2paClaims;
    softwareSignatures = res.softwareList;
    gps = res.gps;
    xmpRawXml = res.xmpRawXml;
    iccProfileName = res.iccProfileName;
    metadataByteEstimate = res.metadataByteEstimate;
  } else if (detected === 'jpeg') {
    const res = parseJpeg(bytes);
    width = res.width;
    height = res.height;
    bitDepth = res.bitDepth;
    colorType = res.colorType;
    jpegSegments = res.segments;
    entries = res.entries;
    aiParams = res.aiParams;
    c2paClaims = res.c2paClaims;
    softwareSignatures = res.softwareList;
    gps = res.gps;
    orientation = res.orientation;
    xmpRawXml = res.xmpRawXml;
    iccProfileName = res.iccProfileName;
    metadataByteEstimate = res.metadataByteEstimate;
  } else {
    const res = parseWebp(bytes);
    width = res.width;
    height = res.height;
    colorType = res.colorType;
    hasAlpha = res.hasAlpha;
    webpChunks = res.chunks;
    entries = res.entries;
    aiParams = res.aiParams;
    c2paClaims = res.c2paClaims;
    softwareSignatures = res.softwareList;
    gps = res.gps;
    orientation = res.orientation;
    xmpRawXml = res.xmpRawXml;
    iccProfileName = res.iccProfileName;
    metadataByteEstimate = res.metadataByteEstimate;
  }

  let pixelStats;
  if (!skipPixelForensics) {
    try {
      const decoded = await decodeImagePixels(bytes, mimeTypeHint || mimeType);
      if (!width || !height) {
        width = decoded.width;
        height = decoded.height;
      }
      if (decoded.hasTransparentPixels) {
        hasAlpha = true;
      }
      pixelStats = computePixelForensicStats(decoded.imageData);
    } catch {
      // Fallback to container header dimensions if decode fails
    }
  }

  const aiAssessment = estimateAiLikelihood({
    format: detected,
    width,
    height,
    entries,
    aiParams,
    c2paClaims,
    softwareSignatures,
    pixelStats,
  });

  return {
    fileName,
    fileSize: bytes.length,
    mimeType,
    format: detected,
    width,
    height,
    hasAlpha,
    bitDepth,
    colorType,
    orientation,
    gps,
    entries,
    pngChunks,
    jpegSegments,
    webpChunks,
    aiParams,
    c2paClaims,
    xmpRawXml,
    iccProfileName,
    softwareSignatures,
    aiAssessment,
    metadataByteEstimate,
    rawBytes: bytes,
    previewUrl,
  };
}
