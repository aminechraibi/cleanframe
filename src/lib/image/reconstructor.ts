import type {
  CleanOptions,
  CleanedResult,
  ImageAnalysisResult,
  ImageFormat,
  MetadataEntry,
  PixelDiffMetrics,
} from '@/src/types/metadata';
import {
  analyzeImageBytes,
  decodeImagePixels,
  formatToMime,
} from '@/src/lib/metadata/analyzer';
import { crc32, decodeLatin1, encodeLatin1 } from '@/src/lib/metadata/binaryUtils';
import { encodeFreshPngBuffer } from './pngEncoder';
import { SOCIAL_SIZE_PRESETS, renderImageToTargetCanvas } from './socialPresets';
import { processPixelsInWorker } from '@/src/lib/pipeline/workerClient';
import { compareHashes, computeSsim } from '@/src/lib/pipeline/metrics';
import type { PipelineDiagnostics } from '@/src/types/pipeline';

/**
 * Builds a minimal valid TIFF/EXIF payload (without "Exif\0\0" prefix)
 * containing only selected string/ASCII EXIF entries so selective EXIF retention works cleanly.
 */
export function buildMinimalExifTiff(entries: MetadataEntry[]): Uint8Array | null {
  const tagMap: Record<string, { tagId: number; ifd: 'ifd0' | 'exif' }> = {
    ImageDescription: { tagId: 0x010e, ifd: 'ifd0' },
    Make: { tagId: 0x010f, ifd: 'ifd0' },
    Model: { tagId: 0x0110, ifd: 'ifd0' },
    Software: { tagId: 0x0131, ifd: 'ifd0' },
    DateTime: { tagId: 0x0132, ifd: 'ifd0' },
    Artist: { tagId: 0x013b, ifd: 'ifd0' },
    HostComputer: { tagId: 0x013c, ifd: 'ifd0' },
    Copyright: { tagId: 0x8298, ifd: 'ifd0' },
    DateTimeOriginal: { tagId: 0x9003, ifd: 'exif' },
    DateTimeDigitized: { tagId: 0x9004, ifd: 'exif' },
    LensMake: { tagId: 0xa433, ifd: 'exif' },
    LensModel: { tagId: 0xa434, ifd: 'exif' },
    CameraOwnerName: { tagId: 0xa430, ifd: 'exif' },
  };

  const ifd0Items: { tagId: number; bytes: Uint8Array }[] = [];
  const exifItems: { tagId: number; bytes: Uint8Array }[] = [];

  for (const e of entries) {
    const def = tagMap[e.key];
    if (!def) continue;
    const encoded = new TextEncoder().encode(e.value + '\0');
    const item = { tagId: def.tagId, bytes: encoded };
    if (def.ifd === 'ifd0') ifd0Items.push(item);
    else exifItems.push(item);
  }

  if (ifd0Items.length === 0 && exifItems.length === 0) return null;

  // Sort by tagId ascending as required by TIFF spec
  ifd0Items.sort((a, b) => a.tagId - b.tagId);
  exifItems.sort((a, b) => a.tagId - b.tagId);

  const hasExifSub = exifItems.length > 0;
  const ifd0Count = ifd0Items.length + (hasExifSub ? 1 : 0);
  const ifd0Offset = 8;
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const exifIfdOffset = ifd0Offset + ifd0Size;
  const exifIfdSize = hasExifSub ? 2 + exifItems.length * 12 + 4 : 0;

  let dataCursor = exifIfdOffset + exifIfdSize;
  const dataChunks: { offset: number; bytes: Uint8Array }[] = [];

  const totalSize =
    dataCursor +
    [...ifd0Items, ...exifItems].reduce(
      (sum, it) => sum + (it.bytes.length > 4 ? it.bytes.length + (it.bytes.length % 2) : 0),
      0
    );

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // Little-endian TIFF header
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifd0Offset, true);

  // Write IFD0
  view.setUint16(ifd0Offset, ifd0Count, true);
  let entryPos = ifd0Offset + 2;

  for (const it of ifd0Items) {
    view.setUint16(entryPos, it.tagId, true);
    view.setUint16(entryPos + 2, 2, true); // ASCII
    view.setUint32(entryPos + 4, it.bytes.length, true);
    if (it.bytes.length <= 4) {
      out.set(it.bytes, entryPos + 8);
    } else {
      view.setUint32(entryPos + 8, dataCursor, true);
      dataChunks.push({ offset: dataCursor, bytes: it.bytes });
      dataCursor += it.bytes.length + (it.bytes.length % 2);
    }
    entryPos += 12;
  }

  if (hasExifSub) {
    view.setUint16(entryPos, 0x8769, true);
    view.setUint16(entryPos + 2, 4, true); // LONG
    view.setUint32(entryPos + 4, 1, true);
    view.setUint32(entryPos + 8, exifIfdOffset, true);
    entryPos += 12;
  }

  view.setUint32(entryPos, 0, true); // Next IFD = 0

  if (hasExifSub) {
    view.setUint16(exifIfdOffset, exifItems.length, true);
    let exPos = exifIfdOffset + 2;
    for (const it of exifItems) {
      view.setUint16(exPos, it.tagId, true);
      view.setUint16(exPos + 2, 2, true);
      view.setUint32(exPos + 4, it.bytes.length, true);
      if (it.bytes.length <= 4) {
        out.set(it.bytes, exPos + 8);
      } else {
        view.setUint32(exPos + 8, dataCursor, true);
        dataChunks.push({ offset: dataCursor, bytes: it.bytes });
        dataCursor += it.bytes.length + (it.bytes.length % 2);
      }
      exPos += 12;
    }
    view.setUint32(exPos, 0, true);
  }

  for (const chunk of dataChunks) {
    out.set(chunk.bytes, chunk.offset);
  }

  return out;
}

export function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(encodeLatin1(type), 4);
  chunk.set(data, 8);
  const crc = crc32(chunk, 4, 8 + data.length);
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function concatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

/**
 * Strips all non-critical ancillary PNG chunks (keeping only IHDR, PLTE, tRNS, IDAT, IEND)
 * and optionally inserts selectively kept PNG chunks or rebuilt eXIf chunk.
 */
function rebuildPngChunks(
  freshPngBytes: Uint8Array,
  extraChunksToInsert: Uint8Array[]
): Uint8Array {
  const view = new DataView(freshPngBytes.buffer, freshPngBytes.byteOffset, freshPngBytes.byteLength);
  const sig = freshPngBytes.subarray(0, 8);
  const parts: Uint8Array[] = [sig];

  let offset = 8;
  let inserted = false;

  while (offset + 12 <= freshPngBytes.length) {
    const length = view.getUint32(offset, false);
    const type = decodeLatin1(freshPngBytes.subarray(offset + 4, offset + 8));
    const end = offset + 12 + length;
    if (end > freshPngBytes.length) break;

    const rawChunk = freshPngBytes.subarray(offset, end);

    if (type === 'IHDR') {
      parts.push(rawChunk);
      if (!inserted && extraChunksToInsert.length > 0) {
        parts.push(...extraChunksToInsert);
        inserted = true;
      }
    } else if (type === 'PLTE' || type === 'tRNS' || type === 'IDAT' || type === 'IEND') {
      parts.push(rawChunk);
    }

    offset = end;
    if (type === 'IEND') break;
  }

  return concatUint8Arrays(parts);
}

/**
 * Strips any browser-emitted APP metadata segments from a freshly encoded JPEG
 * and optionally injects selected APP segments (APP1 EXIF / APP1 XMP / APP2 ICC / APP13 IPTC).
 */
function rebuildJpegSegments(
  freshJpegBytes: Uint8Array,
  extraSegments: Uint8Array[]
): Uint8Array {
  const view = new DataView(freshJpegBytes.buffer, freshJpegBytes.byteOffset, freshJpegBytes.byteLength);
  const parts: Uint8Array[] = [];
  let offset = 0;
  let injected = false;

  while (offset + 1 < freshJpegBytes.length) {
    if (freshJpegBytes[offset] !== 0xff) {
      parts.push(freshJpegBytes.subarray(offset));
      break;
    }
    const marker = freshJpegBytes[offset + 1];
    if (marker === 0xd8) {
      parts.push(freshJpegBytes.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    if (marker === 0xda) {
      if (!injected && extraSegments.length > 0) {
        parts.push(...extraSegments);
        injected = true;
      }
      parts.push(freshJpegBytes.subarray(offset));
      break;
    }
    if (offset + 4 > freshJpegBytes.length) break;
    const len = view.getUint16(offset + 2, false);
    const end = Math.min(freshJpegBytes.length, offset + 2 + len);
    const seg = freshJpegBytes.subarray(offset, end);

    // Keep APP0 (JFIF), DQT, DHT, SOF*, DRI; drop any other APP/COM
    const keep = marker === 0xe0 || !(marker >= 0xe1 && marker <= 0xfe);
    if (keep) {
      parts.push(seg);
      if (marker === 0xe0 && !injected && extraSegments.length > 0) {
        parts.push(...extraSegments);
        injected = true;
      }
    }
    offset = end;
  }

  return concatUint8Arrays(parts);
}

function buildJpegAppSegment(markerByte: number, payload: Uint8Array): Uint8Array {
  const seg = new Uint8Array(4 + payload.length);
  seg[0] = 0xff;
  seg[1] = markerByte;
  const len = payload.length + 2;
  seg[2] = (len >> 8) & 0xff;
  seg[3] = len & 0xff;
  seg.set(payload, 4);
  return seg;
}

/**
 * Rebuilds a clean WebP RIFF container from fresh WebP bytes + optional kept ICCP/EXIF/XMP chunks.
 */
function rebuildWebpContainer(
  freshWebpBytes: Uint8Array,
  width: number,
  height: number,
  extraChunks: { fourCC: string; data: Uint8Array }[]
): Uint8Array {
  const view = new DataView(freshWebpBytes.buffer, freshWebpBytes.byteOffset, freshWebpBytes.byteLength);
  const imageChunks: Uint8Array[] = [];
  let hasAlpha = false;
  let offset = 12;

  while (offset + 8 <= freshWebpBytes.length) {
    const fourCC = decodeLatin1(freshWebpBytes.subarray(offset, offset + 4));
    const len = view.getUint32(offset + 4, true);
    const padded = len + (len % 2 === 1 ? 1 : 0);
    const end = Math.min(freshWebpBytes.length, offset + 8 + padded);
    const raw = freshWebpBytes.subarray(offset, end);

    if (fourCC === 'VP8 ' || fourCC === 'VP8L' || fourCC === 'ALPH') {
      if (fourCC === 'ALPH') hasAlpha = true;
      if (fourCC === 'VP8L' && len >= 5 && (freshWebpBytes[offset + 12] & 0x10) !== 0) {
        hasAlpha = true;
      }
      imageChunks.push(raw);
    } else if (fourCC === 'VP8X' && len >= 1) {
      if ((freshWebpBytes[offset + 8] & 0x10) !== 0) hasAlpha = true;
    }

    offset = offset + 8 + padded;
  }

  const hasIcc = extraChunks.some((c) => c.fourCC === 'ICCP');
  const hasExif = extraChunks.some((c) => c.fourCC === 'EXIF');
  const hasXmp = extraChunks.some((c) => c.fourCC === 'XMP ');

  const parts: Uint8Array[] = [];
  if (hasIcc || hasExif || hasXmp) {
    // Emit VP8X header
    const vp8x = new Uint8Array(18);
    vp8x.set(encodeLatin1('VP8X'), 0);
    new DataView(vp8x.buffer).setUint32(4, 10, true);
    let flags = 0;
    if (hasIcc) flags |= 0x20;
    if (hasAlpha) flags |= 0x10;
    if (hasExif) flags |= 0x08;
    if (hasXmp) flags |= 0x04;
    vp8x[8] = flags;
    const wMinus1 = Math.max(0, width - 1);
    const hMinus1 = Math.max(0, height - 1);
    vp8x[12] = wMinus1 & 0xff;
    vp8x[13] = (wMinus1 >> 8) & 0xff;
    vp8x[14] = (wMinus1 >> 16) & 0xff;
    vp8x[15] = hMinus1 & 0xff;
    vp8x[16] = (hMinus1 >> 8) & 0xff;
    vp8x[17] = (hMinus1 >> 16) & 0xff;
    parts.push(vp8x);
  }

  const order = ['ICCP'];
  for (const c of extraChunks) {
    if (order.includes(c.fourCC)) {
      parts.push(makeRiffChunk(c.fourCC, c.data));
    }
  }
  parts.push(...imageChunks);
  for (const c of extraChunks) {
    if (!order.includes(c.fourCC)) {
      parts.push(makeRiffChunk(c.fourCC, c.data));
    }
  }

  const body = concatUint8Arrays(parts);
  const riff = new Uint8Array(12 + body.length);
  riff.set(encodeLatin1('RIFF'), 0);
  new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
  riff.set(encodeLatin1('WEBP'), 8);
  riff.set(body, 12);
  return riff;
}

function makeRiffChunk(fourCC: string, data: Uint8Array): Uint8Array {
  const padded = data.length + (data.length % 2 === 1 ? 1 : 0);
  const out = new Uint8Array(8 + padded);
  out.set(encodeLatin1(fourCC.padEnd(4, ' ').slice(0, 4)), 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

/**
 * Computes pixel-by-pixel differences between original decoded RGBA pixels and cleaned decoded RGBA pixels,
 * producing both quantitative fidelity metrics and visual diff heatmaps.
 */
export function computePixelDiff(
  orig: ImageData,
  clean: ImageData
): PixelDiffMetrics {
  const width = Math.min(orig.width, clean.width);
  const height = Math.min(orig.height, clean.height);
  const totalPixels = width * height;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = width;
  diffCanvas.height = height;
  const diffCtx = diffCanvas.getContext('2d')!;
  const diffImg = diffCtx.createImageData(width, height);

  const ampCanvas = document.createElement('canvas');
  ampCanvas.width = width;
  ampCanvas.height = height;
  const ampCtx = ampCanvas.getContext('2d')!;
  const ampImg = ampCtx.createImageData(width, height);

  let changedPixels = 0;
  let maxChannelDiff = 0;
  let absSum = 0;
  let sqSum = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const oi = (y * orig.width + x) * 4;
      const ci = (y * clean.width + x) * 4;
      const di = (y * width + x) * 4;

      const dr = Math.abs(orig.data[oi] - clean.data[ci]);
      const dg = Math.abs(orig.data[oi + 1] - clean.data[ci + 1]);
      const db = Math.abs(orig.data[oi + 2] - clean.data[ci + 2]);
      const da = Math.abs(orig.data[oi + 3] - clean.data[ci + 3]);

      const maxC = Math.max(dr, dg, db, da);
      if (maxC > 0) changedPixels++;
      if (maxC > maxChannelDiff) maxChannelDiff = maxC;

      absSum += dr + dg + db + da;
      sqSum += dr * dr + dg * dg + db * db;

      // Exact diff visualization (neutral dark base + crimson/amber pixel difference)
      diffImg.data[di] = Math.min(255, dr * 2);
      diffImg.data[di + 1] = Math.min(255, dg * 2);
      diffImg.data[di + 2] = Math.min(255, db * 2);
      diffImg.data[di + 3] = 255;

      // 16x amplified forensic diff heatmap
      const amp = Math.min(255, Math.round(((dr + dg + db + da) / 4) * 16));
      if (amp === 0) {
        ampImg.data[di] = 15;
        ampImg.data[di + 1] = 23;
        ampImg.data[di + 2] = 42;
      } else {
        ampImg.data[di] = Math.min(255, 80 + amp);
        ampImg.data[di + 1] = Math.max(0, 180 - amp);
        ampImg.data[di + 2] = Math.max(0, 240 - amp);
      }
      ampImg.data[di + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  ampCtx.putImageData(ampImg, 0, 0);

  const identicalPercent =
    totalPixels > 0 ? ((totalPixels - changedPixels) / totalPixels) * 100 : 100;
  const meanAbsoluteError = totalPixels > 0 ? absSum / (totalPixels * 4) : 0;
  const mse = totalPixels > 0 ? sqSum / (totalPixels * 3) : 0;
  const psnrDb = mse === 0 ? null : 10 * Math.log10((255 * 255) / mse);

  return {
    totalPixels,
    changedPixels,
    identicalPercent,
    maxChannelDiff,
    meanAbsoluteError,
    psnrDb,
    diffHeatmapUrl: diffCanvas.toDataURL('image/png'),
    amplifiedDiffUrl: ampCanvas.toDataURL('image/png'),
  };
}

/**
 * Reconstructs the image pixel-by-pixel into a brand-new ImageData buffer and fresh canvas,
 * strips or selectively preserves metadata, verifies the output bytes, and returns comparison data.
 */
export async function reconstructAndCleanImage(
  analysis: ImageAnalysisResult,
  options: CleanOptions
): Promise<CleanedResult> {
  // 1. Decode original pixels (browser bakes EXIF orientation automatically when rendering)
  const origDecoded = await decodeImagePixels(analysis.rawBytes, analysis.mimeType);
  const { width, height, imageData: origImageData, hasTransparentPixels } = origDecoded;

  // 2. Allocate brand-new ImageData buffer & copy pixel-by-pixel
  const freshCanvas = document.createElement('canvas');
  freshCanvas.width = width;
  freshCanvas.height = height;
  const freshCtx = freshCanvas.getContext('2d', { willReadFrequently: true });
  if (!freshCtx) throw new Error('Could not initialize fresh 2D pixel buffer.');

  const freshBuffer = freshCtx.createImageData(width, height);
  const src = origImageData.data;
  const dst = freshBuffer.data;

  const effectiveFormat: ImageFormat = options.pipeline.strictLossless
    ? 'png'
    : options.targetFormat;

  const alphaFlattened = effectiveFormat === 'jpeg' && hasTransparentPixels;

  if (alphaFlattened) {
    // Parse flattenBgColor (#ffffff or #000000)
    const hex = options.flattenBgColor.replace('#', '');
    const bgR = parseInt(hex.slice(0, 2), 16) || 255;
    const bgG = parseInt(hex.slice(2, 4), 16) || 255;
    const bgB = parseInt(hex.slice(4, 6), 16) || 255;

    for (let i = 0; i < src.length; i += 4) {
      const a = src[i + 3] / 255;
      const inv = 1 - a;
      dst[i] = Math.round(src[i] * a + bgR * inv);
      dst[i + 1] = Math.round(src[i + 1] * a + bgG * inv);
      dst[i + 2] = Math.round(src[i + 2] * a + bgB * inv);
      dst[i + 3] = 255;
    }
  } else {
    // Direct pixel-by-pixel RGBA copy preserving exact resolution and transparency
    for (let i = 0; i < src.length; i += 4) {
      dst[i] = src[i];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[i + 2];
      dst[i + 3] = src[i + 3];
    }
  }

  freshCtx.putImageData(freshBuffer, 0, 0);

  // 2b. Optional resize to selected social preset or custom dimensions
  const preset = SOCIAL_SIZE_PRESETS.find((p) => p.id === options.sizePresetId);
  let targetWidth = width;
  let targetHeight = height;
  let sizePresetLabel: string | undefined;

  if (options.sizePresetId === 'custom') {
    targetWidth = Math.max(16, Math.min(8192, Math.round(options.customWidth || width)));
    targetHeight = Math.max(16, Math.min(8192, Math.round(options.customHeight || height)));
    if (targetWidth !== width || targetHeight !== height) {
      sizePresetLabel = `Custom ${targetWidth}×${targetHeight}`;
    }
  } else if (preset && preset.id !== 'original' && preset.width > 0 && preset.height > 0) {
    targetWidth = preset.width;
    targetHeight = preset.height;
    sizePresetLabel = `${preset.label} (${preset.ratio})`;
  }

  const isResized = targetWidth !== width || targetHeight !== height;
  let exportCanvas = freshCanvas;
  let referenceImageData = origImageData;
  let exportHasAlpha = hasTransparentPixels;

  if (isResized) {
    const effectiveBackdrop =
      effectiveFormat === 'jpeg' && options.backdrop === 'transparent'
        ? 'white'
        : options.backdrop;
    exportCanvas = renderImageToTargetCanvas(
      freshCanvas,
      targetWidth,
      targetHeight,
      options.fitMode,
      effectiveBackdrop,
      options.backdropCustomColor
    );
    const outCtx = exportCanvas.getContext('2d', { willReadFrequently: true })!;
    referenceImageData = outCtx.getImageData(0, 0, targetWidth, targetHeight);
    exportHasAlpha = false;
    const rd = referenceImageData.data;
    for (let i = 3; i < rd.length; i += 4) {
      if (rd[i] < 255) {
        exportHasAlpha = true;
        break;
      }
    }
    if (effectiveFormat === 'jpeg' && exportHasAlpha) {
      // Flatten any remaining transparent pixels for JPEG
      const hex = options.flattenBgColor.replace('#', '');
      const bgR = parseInt(hex.slice(0, 2), 16) || 255;
      const bgG = parseInt(hex.slice(2, 4), 16) || 255;
      const bgB = parseInt(hex.slice(4, 6), 16) || 255;
      for (let i = 0; i < rd.length; i += 4) {
        const a = rd[i + 3] / 255;
        const inv = 1 - a;
        rd[i] = Math.round(rd[i] * a + bgR * inv);
        rd[i + 1] = Math.round(rd[i + 1] * a + bgG * inv);
        rd[i + 2] = Math.round(rd[i + 2] * a + bgB * inv);
        rd[i + 3] = 255;
      }
      outCtx.putImageData(referenceImageData, 0, 0);
      exportHasAlpha = false;
    }
  }

  // 2c. Execute ordered modular processing pipeline in Web Worker (Geometric -> DCT -> Noise -> Dithering)
  const shouldRunTransforms =
    !options.pipeline.strictLossless && options.pipeline.masterEnabled;

  let workerEngine: PipelineDiagnostics['engineUsed'] = 'typed-array-worker';
  let workerTimeMs = 0;
  let stagesApplied: string[] = [];
  let encodedImageData = referenceImageData;

  if (shouldRunTransforms) {
    const workerOut = await processPixelsInWorker({
      rgbaBytes: referenceImageData.data,
      width: targetWidth,
      height: targetHeight,
      config: options.pipeline,
    });
    workerEngine = workerOut.engineUsed;
    workerTimeMs = workerOut.processingTimeMs;
    stagesApplied = workerOut.stagesApplied;

    const outCtx = exportCanvas.getContext('2d', { willReadFrequently: true })!;
    const transformedData = outCtx.createImageData(targetWidth, targetHeight);
    transformedData.data.set(workerOut.rgbaBytes);
    outCtx.putImageData(transformedData, 0, 0);
    encodedImageData = transformedData;
  }

  if (options.pipeline.metadataCleanEnabled) {
    stagesApplied = [
      ...stagesApplied,
      options.mode === 'complete'
        ? 'Metadata Strip (Complete)'
        : 'Metadata Strip (Selective)',
    ];
  } else {
    stagesApplied = [...stagesApplied, 'Metadata Preserved'];
  }

  // 3. Encode fresh pixel buffer to clean container blob
  const targetMime = formatToMime(effectiveFormat);
  const canvasEncode = (q?: number) =>
    new Promise<Blob>((resolve, reject) => {
      exportCanvas.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(new Error(`Failed to encode ${effectiveFormat.toUpperCase()} buffer.`)),
        targetMime,
        q
      );
    });

  let finalBytes: Uint8Array;
  let encodedQuality: number | undefined;

  if (effectiveFormat === 'png') {
    const [canvasBlob, customPng] = await Promise.all([
      canvasEncode(),
      encodeFreshPngBuffer(encodedImageData, exportHasAlpha),
    ]);
    const canvasPngBytes = rebuildPngChunks(
      new Uint8Array(await canvasBlob.arrayBuffer()),
      []
    );
    if (customPng && customPng.length <= canvasPngBytes.length) {
      finalBytes = customPng;
    } else {
      finalBytes = canvasPngBytes;
    }
  } else if (options.qualityMode === 'auto') {
    // Match or beat original pixel payload size when re-encoding same lossy format
    const sameFormat = effectiveFormat === analysis.format;
    const targetMaxBytes = sameFormat
      ? Math.max(1024, analysis.fileSize - analysis.metadataByteEstimate)
      : Math.max(1024, Math.round(analysis.fileSize * 0.95));

    const highBlob = await canvasEncode(0.92);
    if (highBlob.size <= targetMaxBytes) {
      finalBytes = new Uint8Array(await highBlob.arrayBuffer());
      encodedQuality = 0.92;
    } else if (!sameFormat) {
      // Converting from lossless PNG -> JPEG/WebP: default to crisp 0.88
      const balancedBlob = await canvasEncode(0.88);
      finalBytes = new Uint8Array(await balancedBlob.arrayBuffer());
      encodedQuality = 0.88;
    } else {
      // Binary search highest quality in [0.72, 0.91] that stays <= targetMaxBytes
      let low = 0.72;
      let high = 0.91;
      let bestBlob = await canvasEncode(low);
      let bestQ = low;

      if (bestBlob.size <= targetMaxBytes) {
        for (let step = 0; step < 5; step++) {
          const mid = Math.round(((low + high) / 2) * 100) / 100;
          if (mid === low || mid === high) break;
          const midBlob = await canvasEncode(mid);
          if (midBlob.size <= targetMaxBytes) {
            bestBlob = midBlob;
            bestQ = mid;
            low = mid;
          } else {
            high = mid;
          }
        }
      }
      finalBytes = new Uint8Array(await bestBlob.arrayBuffer());
      encodedQuality = bestQ;
    }
  } else {
    const rawEncodedBlob = await canvasEncode(options.quality);
    finalBytes = new Uint8Array(await rawEncodedBlob.arrayBuffer());
    encodedQuality = options.quality;
  }

  // 4. Container-level sanitation & selective retention
  const keepAllMetadata = !options.pipeline.metadataCleanEnabled;
  const effectiveMode = keepAllMetadata ? 'selective' : options.mode;
  const effectiveKeptIds = keepAllMetadata
    ? analysis.entries.map((e) => e.id)
    : options.keptEntryIds;
  const effectiveKeptChunkIndices = keepAllMetadata
    ? analysis.pngChunks.map((c) => c.index)
    : options.keptChunkIndices;

  const keptEntries =
    effectiveMode === 'selective'
      ? analysis.entries.filter((e) => effectiveKeptIds.includes(e.id))
      : [];

  if (effectiveFormat === 'png') {
    const extraChunks: Uint8Array[] = [];
    if (effectiveMode === 'selective') {
      // Re-inject kept EXIF tags as a clean minimal eXIf chunk
      const keptExif = keptEntries.filter(
        (e) => e.category === 'exif' || e.category === 'software'
      );
      const tiffBytes = buildMinimalExifTiff(keptExif);
      if (tiffBytes) {
        extraChunks.push(buildPngChunk('eXIf', tiffBytes));
      }

      // Re-inject kept PNG text/ancillary chunks if original was PNG
      if (analysis.format === 'png') {
        const keptChunkSet = new Set(effectiveKeptChunkIndices);
        for (const chunk of analysis.pngChunks) {
          if (
            chunk.type !== 'IHDR' &&
            chunk.type !== 'PLTE' &&
            chunk.type !== 'tRNS' &&
            chunk.type !== 'IDAT' &&
            chunk.type !== 'IEND' &&
            chunk.type !== 'eXIf'
          ) {
            // Check if kept by chunk index or matching metadata entry
            const matchingEntry = analysis.entries.find(
              (e) => e.sourceContainer === `PNG ${chunk.type} #${chunk.index}` ||
                (chunk.type === 'iCCP' && e.category === 'icc') ||
                (chunk.type === 'pHYs' && e.key.startsWith('pHYs')) ||
                (chunk.type === 'tIME' && e.key.startsWith('tIME'))
            );
            if (
              keptChunkSet.has(chunk.index) ||
              (matchingEntry && effectiveKeptIds.includes(matchingEntry.id))
            ) {
              extraChunks.push(chunk.rawChunkBytes);
            }
          }
        }
      }
    }
    finalBytes = rebuildPngChunks(finalBytes, extraChunks);
  } else if (effectiveFormat === 'jpeg') {
    const extraSegments: Uint8Array[] = [];
    if (effectiveMode === 'selective') {
      const keptExif = keptEntries.filter(
        (e) => e.category === 'exif' || e.category === 'software'
      );
      const tiffBytes = buildMinimalExifTiff(keptExif);
      if (tiffBytes) {
        const payload = concatUint8Arrays([encodeLatin1('Exif\0\0'), tiffBytes]);
        extraSegments.push(buildJpegAppSegment(0xe1, payload));
      }

      // Preserve ICC profile if original was JPEG and ICC was kept
      if (analysis.format === 'jpeg') {
        const iccKept = keptEntries.some((e) => e.category === 'icc');
        if (iccKept) {
          for (const seg of analysis.jpegSegments) {
            if (seg.markerName === 'APP2') {
              extraSegments.push(seg.rawSegmentBytes);
            }
          }
        }
        const xmpKept = keptEntries.some((e) => e.category === 'xmp');
        if (xmpKept) {
          for (const seg of analysis.jpegSegments) {
            if (
              seg.markerName === 'APP1' &&
              decodeLatin1(seg.rawSegmentBytes.subarray(4, 33)).startsWith(
                'http://ns.adobe.com/xap/1.0/'
              )
            ) {
              extraSegments.push(seg.rawSegmentBytes);
            }
          }
        }
        const iptcKept = keptEntries.some((e) => e.category === 'iptc');
        if (iptcKept) {
          for (const seg of analysis.jpegSegments) {
            if (seg.markerName === 'APP13') {
              extraSegments.push(seg.rawSegmentBytes);
            }
          }
        }
      }
    }
    finalBytes = rebuildJpegSegments(finalBytes, extraSegments);
  } else if (effectiveFormat === 'webp') {
    const extraChunks: { fourCC: string; data: Uint8Array }[] = [];
    if (effectiveMode === 'selective') {
      const keptExif = keptEntries.filter(
        (e) => e.category === 'exif' || e.category === 'software'
      );
      const tiffBytes = buildMinimalExifTiff(keptExif);
      if (tiffBytes) {
        extraChunks.push({ fourCC: 'EXIF', data: tiffBytes });
      }
      if (analysis.format === 'webp') {
        const iccKept = keptEntries.some((e) => e.category === 'icc');
        const xmpKept = keptEntries.some((e) => e.category === 'xmp');
        for (const ch of analysis.webpChunks) {
          if (ch.fourCC === 'ICCP' && iccKept) {
            extraChunks.push({ fourCC: 'ICCP', data: ch.rawChunkBytes.subarray(8, 8 + ch.length) });
          }
          if (ch.fourCC === 'XMP ' && xmpKept) {
            extraChunks.push({ fourCC: 'XMP ', data: ch.rawChunkBytes.subarray(8, 8 + ch.length) });
          }
        }
      }
    }
    finalBytes = rebuildWebpContainer(finalBytes, targetWidth, targetHeight, extraChunks);
  }

  // 5. Create final Blob & Object URL
  const finalCopy = new Uint8Array(finalBytes.byteLength);
  finalCopy.set(finalBytes);
  const finalBlob = new Blob([finalCopy], { type: targetMime });
  const objectUrl = URL.createObjectURL(finalBlob);

  // Build cleaned filename
  const dotIdx = analysis.fileName.lastIndexOf('.');
  const baseName = dotIdx !== -1 ? analysis.fileName.slice(0, dotIdx) : analysis.fileName;
  const ext = effectiveFormat === 'jpeg' ? 'jpg' : effectiveFormat;
  const sizeSuffix = isResized ? `_${targetWidth}x${targetHeight}` : '';
  const suffixTag = options.pipeline.metadataCleanEnabled ? '_clean' : '_processed';
  const outFileName = `${baseName}${sizeSuffix}${suffixTag}.${ext}`;

  // 6. Decode exported bytes to measure exact pixel differences and SSIM/PSNR/pHash/dHash
  const cleanDecoded = await decodeImagePixels(finalBytes, targetMime);
  const pixelDiff = computePixelDiff(referenceImageData, cleanDecoded.imageData);
  const ssim = computeSsim(
    referenceImageData.data,
    cleanDecoded.imageData.data,
    targetWidth,
    targetHeight
  );
  const hashes = compareHashes(
    referenceImageData.data,
    cleanDecoded.imageData.data,
    targetWidth,
    targetHeight
  );

  const diagnostics: PipelineDiagnostics = {
    psnrDb: pixelDiff.psnrDb,
    ssim,
    pHash: hashes.pHash,
    dHash: hashes.dHash,
    engineUsed: workerEngine,
    processingTimeMs: workerTimeMs,
    stagesApplied: [
      ...stagesApplied,
      `Encode ${effectiveFormat.toUpperCase()}${
        encodedQuality ? ` (Q${Math.round(encodedQuality * 100)})` : ' (Lossless)'
      }`,
    ],
    changedPixelsPercent: 100 - pixelDiff.identicalPercent,
    meanAbsoluteError: pixelDiff.meanAbsoluteError,
    maxChannelDiff: pixelDiff.maxChannelDiff,
  };

  // 7. Run full verification scan on the exported binary bytes
  const verificationAnalysis = await analyzeImageBytes(
    finalBytes,
    outFileName,
    targetMime,
    objectUrl,
    true
  );

  const remainingMetadataCount = verificationAnalysis.entries.length;
  const removedCount = Math.max(0, analysis.entries.length - keptEntries.length);
  const sizeDeltaBytes = finalBytes.length - analysis.fileSize;
  const sizeDeltaPercent =
    analysis.fileSize > 0 ? (sizeDeltaBytes / analysis.fileSize) * 100 : 0;

  return {
    blob: finalBlob,
    bytes: finalBytes,
    objectUrl,
    format: effectiveFormat,
    fileName: outFileName,
    width: targetWidth,
    height: targetHeight,
    fileSize: finalBytes.length,
    sizeDeltaBytes,
    sizeDeltaPercent,
    encodedQuality,
    sizePresetLabel,
    resizedFrom: isResized ? { width, height } : undefined,
    orientationBaked: Boolean(analysis.orientation && analysis.orientation !== 1),
    alphaFlattened,
    pixelDiff,
    diagnostics,
    verificationAnalysis,
    remainingMetadataCount,
    removedCount,
    keptCount: keptEntries.length,
    verifiedClean:
      effectiveMode === 'complete'
        ? remainingMetadataCount === 0
        : remainingMetadataCount <= keptEntries.length,
  };
}
