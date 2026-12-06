import type { PipelineConfig } from '@/src/types/pipeline';
import {
  createMulberry32,
  deriveStageSeed,
  nextApproxGaussian,
} from './prng';

export interface OpenCvLike {
  Mat: new (rows?: number, cols?: number, type?: number) => OpenCvMatLike;
  matFromImageData?: (imgData: { data: Uint8ClampedArray; width: number; height: number }) => OpenCvMatLike;
  Size: new (w: number, h: number) => unknown;
  CV_8UC4: number;
  CV_32FC1: number;
  CV_64FC1: number;
  INTER_CUBIC: number;
  BORDER_REFLECT_101: number;
  warpAffine: (
    src: OpenCvMatLike,
    dst: OpenCvMatLike,
    M: OpenCvMatLike,
    dsize: unknown,
    flags: number,
    borderMode: number
  ) => void;
  dct?: (src: OpenCvMatLike, dst: OpenCvMatLike, flags?: number) => void;
  DCT_INVERSE?: number;
}

export interface OpenCvMatLike {
  data: Uint8Array;
  data32F: Float32Array;
  data64F: Float64Array;
  delete: () => void;
}

/**
 * Computes normalized Sobel gradient magnitude [0..1] per pixel.
 * High values correspond to sharp typography, Arabic calligraphy/diacritics, and logo edges.
 */
export function computeEdgeProtectionMap(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Float32Array {
  const n = width * height;
  const lum = new Float32Array(n);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    lum[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }

  const edge = new Float32Array(n);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const tl = lum[row - width + x - 1];
      const tc = lum[row - width + x];
      const tr = lum[row - width + x + 1];
      const ml = lum[row + x - 1];
      const mr = lum[row + x + 1];
      const bl = lum[row + width + x - 1];
      const bc = lum[row + width + x];
      const br = lum[row + width + x + 1];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gx * gx + gy * gy) / 360;
      edge[row + x] = mag > 1 ? 1 : mag;
    }
  }
  return edge;
}

function reflect101(idx: number, max: number): number {
  if (max <= 1) return 0;
  let v = idx;
  while (v < 0 || v >= max) {
    if (v < 0) v = -v;
    if (v >= max) v = 2 * max - 2 - v;
  }
  return v;
}

function cubicWeight(t: number): number {
  const a = -0.5; // Catmull-Rom
  const x = Math.abs(t);
  if (x <= 1) {
    return (a + 2) * x * x * x - (a + 3) * x * x + 1;
  }
  if (x < 2) {
    return a * x * x * x - 5 * a * x * x + 8 * a * x - 4 * a;
  }
  return 0;
}

/**
 * Stage 1: Subpixel Geometric Transformation (TypedArray Catmull-Rom Bicubic OR OpenCV.js warpAffine).
 * Preserves exact width x height and protects crisp edges/text when enabled.
 */
export function applySubpixelGeometric(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  seed: number,
  preserveEdgesAndText: boolean,
  cv?: OpenCvLike | null
): { output: Uint8ClampedArray; usedOpenCv: boolean } {
  if (intensity <= 0 || width < 4 || height < 4) {
    return { output: new Uint8ClampedArray(rgba), usedOpenCv: false };
  }

  const rand = createMulberry32(deriveStageSeed(seed, 0x10293847));
  const norm = Math.max(0, Math.min(1, intensity / 100));

  // Keep subpixel displacement crisp enough to preserve Arabic text & logos
  const maxShift = preserveEdgesAndText ? 0.38 : 0.68;
  const maxAngleDeg = preserveEdgesAndText ? 0.14 : 0.28;
  const maxZoom = preserveEdgesAndText ? 0.0022 : 0.0042;

  const dx = (rand() * 2 - 1) * maxShift * norm;
  const dy = (rand() * 2 - 1) * maxShift * norm;
  const angleRad = (((rand() * 2 - 1) * maxAngleDeg * norm) * Math.PI) / 180;
  const scale = 1 + maxZoom * norm;

  const cx = width * 0.5;
  const cy = height * 0.5;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  // Use OpenCV.js warpAffine if loaded and ready
  if (cv && cv.warpAffine && cv.Mat && cv.Size) {
    let srcMat: OpenCvMatLike | null = null;
    let dstMat: OpenCvMatLike | null = null;
    let mMat: OpenCvMatLike | null = null;
    try {
      srcMat = new cv.Mat(height, width, cv.CV_8UC4);
      srcMat.data.set(rgba);
      dstMat = new cv.Mat(height, width, cv.CV_8UC4);
      mMat = new cv.Mat(2, 3, cv.CV_64FC1);

      const a = cosA * scale;
      const b = sinA * scale;
      const tx = (1 - a) * cx - b * cy + dx;
      const ty = b * cx + (1 - a) * cy + dy;

      mMat.data64F.set([a, b, tx, -b, a, ty]);
      cv.warpAffine(
        srcMat,
        dstMat,
        mMat,
        new cv.Size(width, height),
        cv.INTER_CUBIC,
        cv.BORDER_REFLECT_101
      );
      const out = new Uint8ClampedArray(dstMat.data);
      return { output: out, usedOpenCv: true };
    } catch {
      // Fallback transparently to TypedArray bicubic warp below
    } finally {
      srcMat?.delete();
      dstMat?.delete();
      mMat?.delete();
    }
  }

  // TypedArray Catmull-Rom Bicubic Warp (inverse mapping)
  const out = new Uint8ClampedArray(rgba.length);
  const invScale = 1 / scale;

  for (let y = 0; y < height; y++) {
    const py = y - cy - dy;
    for (let x = 0; x < width; x++) {
      const px = x - cx - dx;

      // Inverse affine transform
      const sx = (cosA * px + sinA * py) * invScale + cx;
      const sy = (-sinA * px + cosA * py) * invScale + cy;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;

      const wx0 = cubicWeight(fx + 1);
      const wx1 = cubicWeight(fx);
      const wx2 = cubicWeight(fx - 1);
      const wx3 = cubicWeight(fx - 2);
      const wx = [wx0, wx1, wx2, wx3];

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let j = -1; j <= 2; j++) {
        const wy = cubicWeight(fy - j);
        const ry = reflect101(y0 + j, height) * width;
        for (let i = -1; i <= 2; i++) {
          const w = wy * wx[i + 1];
          const rx = reflect101(x0 + i, width);
          const pIdx = (ry + rx) * 4;
          r += rgba[pIdx] * w;
          g += rgba[pIdx + 1] * w;
          b += rgba[pIdx + 2] * w;
          a += rgba[pIdx + 3] * w;
        }
      }

      const dIdx = (y * width + x) * 4;
      out[dIdx] = r < 0 ? 0 : r > 255 ? 255 : r;
      out[dIdx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      out[dIdx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      out[dIdx + 3] = a < 0 ? 0 : a > 255 ? 255 : a;
    }
  }

  return { output: out, usedOpenCv: false };
}

// Precomputed 8x8 DCT-II basis matrix
const DCT8_COS = (() => {
  const m = new Float32Array(64);
  for (let u = 0; u < 8; u++) {
    const alpha = u === 0 ? Math.SQRT1_2 : 1;
    const scale = 0.5 * alpha;
    for (let x = 0; x < 8; x++) {
      m[u * 8 + x] = scale * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
    }
  }
  return m;
})();

function forwardDct8x8(block: Float32Array, out: Float32Array): void {
  const tmp = new Float32Array(64);
  // Rows
  for (let y = 0; y < 8; y++) {
    const r = y * 8;
    for (let u = 0; u < 8; u++) {
      let s = 0;
      const c = u * 8;
      for (let x = 0; x < 8; x++) {
        s += block[r + x] * DCT8_COS[c + x];
      }
      tmp[r + u] = s;
    }
  }
  // Cols
  for (let v = 0; v < 8; v++) {
    const c = v * 8;
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let y = 0; y < 8; y++) {
        s += tmp[y * 8 + u] * DCT8_COS[c + y];
      }
      out[c + u] = s;
    }
  }
}

function inverseDct8x8(coeffs: Float32Array, out: Float32Array): void {
  const tmp = new Float32Array(64);
  // Rows (transpose of DCT8_COS)
  for (let v = 0; v < 8; v++) {
    const r = v * 8;
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let u = 0; u < 8; u++) {
        s += coeffs[r + u] * DCT8_COS[u * 8 + x];
      }
      tmp[r + x] = s;
    }
  }
  // Cols
  for (let y = 0; y < 8; y++) {
    const r = y * 8;
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let v = 0; v < 8; v++) {
        s += tmp[v * 8 + x] * DCT8_COS[v * 8 + y];
      }
      out[r + x] = s;
    }
  }
}

/**
 * Stage 2: DCT-Based Mid-Frequency Perturbation on YCbCr Luminance (8x8 blocks).
 * Preserves DC (brightness) and attenuates on high-gradient edge blocks (Arabic text/logos).
 */
export function applyDctPerturbation(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  seed: number,
  edgeMap: Float32Array | null,
  cv?: OpenCvLike | null
): { output: Uint8ClampedArray; usedOpenCv: boolean } {
  if (intensity <= 0 || width < 8 || height < 8) {
    return { output: new Uint8ClampedArray(rgba), usedOpenCv: false };
  }

  const out = new Uint8ClampedArray(rgba);
  const rand = createMulberry32(deriveStageSeed(seed, 0x5f3759df));
  const norm = Math.max(0, Math.min(1, intensity / 100));
  const amp = 0.8 + norm * 8.5; // coefficient perturbation amplitude in Y-DCT domain

  const n = width * height;
  const Y = new Float32Array(n);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    Y[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }

  // Optional OpenCV whole-plane DCT when dimensions are even and cv.dct is present
  let usedOpenCv = false;
  if (cv && cv.dct && cv.DCT_INVERSE !== undefined && width % 2 === 0 && height % 2 === 0) {
    let matY: OpenCvMatLike | null = null;
    let matFreq: OpenCvMatLike | null = null;
    let matRec: OpenCvMatLike | null = null;
    try {
      matY = new cv.Mat(height, width, cv.CV_32FC1);
      matY.data32F.set(Y);
      matFreq = new cv.Mat(height, width, cv.CV_32FC1);
      matRec = new cv.Mat(height, width, cv.CV_32FC1);

      cv.dct(matY, matFreq);
      const freq = matFreq.data32F;
      const minBandY = Math.floor(height * 0.18);
      const maxBandY = Math.floor(height * 0.55);
      const minBandX = Math.floor(width * 0.18);
      const maxBandX = Math.floor(width * 0.55);
      const planeAmp = amp * 1.4;

      for (let fy = minBandY; fy < maxBandY; fy++) {
        const row = fy * width;
        for (let fx = minBandX; fx < maxBandX; fx++) {
          freq[row + fx] += (rand() * 2 - 1) * planeAmp;
        }
      }

      cv.dct(matFreq, matRec, cv.DCT_INVERSE);
      const recY = matRec.data32F;
      for (let p = 0; p < n; p++) {
        const protect = edgeMap ? 1 - 0.9 * edgeMap[p] : 1;
        const delta = (recY[p] - Y[p]) * protect;
        const i = p * 4;
        out[i] = Math.max(0, Math.min(255, Math.round(rgba[i] + delta)));
        out[i + 1] = Math.max(0, Math.min(255, Math.round(rgba[i + 1] + delta)));
        out[i + 2] = Math.max(0, Math.min(255, Math.round(rgba[i + 2] + delta)));
      }
      usedOpenCv = true;
      return { output: out, usedOpenCv };
    } catch {
      // Fallback to block 8x8 TypedArray DCT
    } finally {
      matY?.delete();
      matFreq?.delete();
      matRec?.delete();
    }
  }

  const block = new Float32Array(64);
  const coeffs = new Float32Array(64);
  const rec = new Float32Array(64);

  for (let by = 0; by + 8 <= height; by += 8) {
    for (let bx = 0; bx + 8 <= width; bx += 8) {
      let edgeSum = 0;
      for (let dy = 0; dy < 8; dy++) {
        const row = (by + dy) * width + bx;
        for (let dx = 0; dx < 8; dx++) {
          const p = row + dx;
          block[dy * 8 + dx] = Y[p] - 128;
          if (edgeMap) edgeSum += edgeMap[p];
        }
      }

      // Skip or heavily attenuate perturbation on crisp high-contrast logo/Arabic-text blocks
      const avgEdge = edgeMap ? edgeSum / 64 : 0;
      const blockScale = Math.max(0.08, 1 - avgEdge * 2.4);

      forwardDct8x8(block, coeffs);

      // Perturb mid-frequency AC band (3 <= u+v <= 7)
      for (let v = 0; v < 8; v++) {
        for (let u = 0; u < 8; u++) {
          const band = u + v;
          if (band >= 3 && band <= 7) {
            coeffs[v * 8 + u] += (rand() * 2 - 1) * amp * blockScale;
          }
        }
      }

      inverseDct8x8(coeffs, rec);

      for (let dy = 0; dy < 8; dy++) {
        const row = (by + dy) * width + bx;
        for (let dx = 0; dx < 8; dx++) {
          const p = row + dx;
          const protect = edgeMap ? 1 - 0.88 * edgeMap[p] : 1;
          const delta = (rec[dy * 8 + dx] + 128 - Y[p]) * protect;
          const i = p * 4;
          out[i] = Math.max(0, Math.min(255, Math.round(rgba[i] + delta)));
          out[i + 1] = Math.max(0, Math.min(255, Math.round(rgba[i + 1] + delta)));
          out[i + 2] = Math.max(0, Math.min(255, Math.round(rgba[i + 2] + delta)));
        }
      }
    }
  }

  return { output: out, usedOpenCv: false };
}

/**
 * Stage 3a: Low-Amplitude Seeded Noise (luma-coupled, edge-protected).
 */
export function applyLowAmplitudeNoise(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  seed: number,
  edgeMap: Float32Array | null
): Uint8ClampedArray {
  if (intensity <= 0) return new Uint8ClampedArray(rgba);

  const out = new Uint8ClampedArray(rgba);
  const rand = createMulberry32(deriveStageSeed(seed, 0x9e3779b9));
  const norm = Math.max(0, Math.min(1, intensity / 100));
  const sigma = 0.4 + norm * 3.8; // LSB standard deviation

  const totalPixels = width * height;
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    if (out[i + 3] === 0) continue;

    const protect = edgeMap ? 1 - 0.9 * edgeMap[p] : 1;
    const lumaNoise = nextApproxGaussian(rand) * sigma * protect;
    // Slight subtle chroma jitter (15% of luma noise)
    const rDelta = lumaNoise + (rand() - 0.5) * sigma * 0.25 * protect;
    const gDelta = lumaNoise + (rand() - 0.5) * sigma * 0.2 * protect;
    const bDelta = lumaNoise + (rand() - 0.5) * sigma * 0.25 * protect;

    out[i] = Math.max(0, Math.min(255, Math.round(out[i] + rDelta)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(out[i + 1] + gDelta)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(out[i + 2] + bDelta)));
  }

  return out;
}

// 4x4 Bayer ordered threshold matrix normalized to [-0.5, +0.5]
const BAYER_4X4 = [
  -0.46875, 0.03125, -0.34375, 0.15625,
  0.28125, -0.21875, 0.40625, -0.09375,
  -0.28125, 0.21875, -0.40625, 0.09375,
  0.46875, -0.03125, 0.34375, -0.15625,
];

/**
 * Stage 3b: Adaptive Edge-Aware Dithering.
 * Applies spatial Bayer micro-dithering strictly in low-gradient regions while leaving crisp edges untouched.
 */
export function applyAdaptiveDithering(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  seed: number,
  edgeMap: Float32Array | null,
  redundancyScale = 1
): Uint8ClampedArray {
  if (intensity <= 0) return new Uint8ClampedArray(rgba);

  const out = new Uint8ClampedArray(rgba);
  const rand = createMulberry32(deriveStageSeed(seed, 0x243f6a88));
  const norm = Math.max(0, Math.min(1, intensity / 100)) * redundancyScale;
  const stepAmp = (0.6 + norm * 3.2);

  // Randomize Bayer origin offset deterministically from seed
  const ox = Math.floor(rand() * 4);
  const oy = Math.floor(rand() * 4);

  for (let y = 0; y < height; y++) {
    const by = (y + oy) & 3;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const p = row + x;
      const i = p * 4;
      if (out[i + 3] === 0) continue;

      const edgeVal = edgeMap ? edgeMap[p] : 0;
      if (edgeVal > 0.35) continue; // protect logos and Arabic text edges completely

      const weight = 1 - edgeVal / 0.35;
      const bayer = BAYER_4X4[by * 4 + ((x + ox) & 3)];
      const delta = bayer * stepAmp * weight;

      out[i] = Math.max(0, Math.min(255, Math.round(out[i] + delta)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round(out[i + 1] + delta)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round(out[i + 2] + delta)));
    }
  }

  return out;
}

/**
 * Executes the ordered modular pipeline on an RGBA buffer:
 * 1. Geometric Transformations -> 2. Frequency Processing (DCT) -> 3. Pixel-Level Processing (Noise -> Adaptive Dithering)
 */
export function runOrderedPixelPipeline(
  inputRgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: PipelineConfig,
  cv?: OpenCvLike | null
): {
  outputRgba: Uint8ClampedArray;
  stagesApplied: string[];
  usedOpenCv: boolean;
} {
  if (config.strictLossless || !config.masterEnabled) {
    return {
      outputRgba: new Uint8ClampedArray(inputRgba),
      stagesApplied: [],
      usedOpenCv: false,
    };
  }

  let current = new Uint8ClampedArray(inputRgba);
  const stagesApplied: string[] = [];
  let usedOpenCv = false;

  // Stage 1: Geometric Transformations
  if (config.subpixelGeo.enabled && config.subpixelGeo.intensity > 0) {
    const geoRes = applySubpixelGeometric(
      current,
      width,
      height,
      config.subpixelGeo.intensity,
      config.seed,
      config.preserveEdgesAndText,
      cv
    );
    current = new Uint8ClampedArray(geoRes.output);
    if (geoRes.usedOpenCv) usedOpenCv = true;
    stagesApplied.push(`Subpixel Geometric (${config.subpixelGeo.intensity}%)`);
  }

  // Compute edge protection map AFTER geometric alignment so edges align 1:1
  const needPixelOrFreq =
    (config.dctPerturb.enabled && config.dctPerturb.intensity > 0) ||
    (config.lowAmpNoise.enabled && config.lowAmpNoise.intensity > 0) ||
    (config.adaptiveDither.enabled && config.adaptiveDither.intensity > 0);

  const edgeMap =
    needPixelOrFreq && config.preserveEdgesAndText
      ? computeEdgeProtectionMap(current, width, height)
      : null;

  // Stage 2: Frequency Processing (DCT)
  if (config.dctPerturb.enabled && config.dctPerturb.intensity > 0) {
    const dctRes = applyDctPerturbation(
      current,
      width,
      height,
      config.dctPerturb.intensity,
      config.seed,
      edgeMap,
      cv
    );
    current = new Uint8ClampedArray(dctRes.output);
    if (dctRes.usedOpenCv) usedOpenCv = true;
    stagesApplied.push(`DCT Frequency (${config.dctPerturb.intensity}%)`);
  }

  // Stage 3a: Pixel-Level Noise
  const noiseActive = config.lowAmpNoise.enabled && config.lowAmpNoise.intensity > 0;
  if (noiseActive) {
    current = new Uint8ClampedArray(
      applyLowAmplitudeNoise(
        current,
        width,
        height,
        config.lowAmpNoise.intensity,
        config.seed,
        edgeMap
      )
    );
    stagesApplied.push(`Low-Amplitude Noise (${config.lowAmpNoise.intensity}%)`);
  }

  // Stage 3b: Pixel-Level Adaptive Dithering (automatically attenuated if Noise is also active)
  if (config.adaptiveDither.enabled && config.adaptiveDither.intensity > 0) {
    const redundancyScale = noiseActive ? 0.55 : 1.0;
    current = new Uint8ClampedArray(
      applyAdaptiveDithering(
        current,
        width,
        height,
        config.adaptiveDither.intensity,
        config.seed,
        edgeMap,
        redundancyScale
      )
    );
    stagesApplied.push(`Adaptive Dithering (${config.adaptiveDither.intensity}%)`);
  }

  return {
    outputRgba: current,
    stagesApplied,
    usedOpenCv,
  };
}
