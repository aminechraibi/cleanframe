import type { HashDiagnostic } from '@/src/types/pipeline';

function extractLuminance(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Float32Array {
  const lum = new Float32Array(width * height);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    lum[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }
  return lum;
}

/**
 * Area-averaged / bilinear downsampler for grayscale luminance arrays.
 */
function resizeGray(
  src: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Float32Array {
  const dst = new Float32Array(dw * dh);
  const scaleX = sw / dw;
  const scaleY = sh / dh;

  for (let dy = 0; dy < dh; dy++) {
    const sy0 = dy * scaleY;
    const sy1 = Math.min(sh, sy0 + scaleY);
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(sh - 1, Math.floor(sy1));

    for (let dx = 0; dx < dw; dx++) {
      const sx0 = dx * scaleX;
      const sx1 = Math.min(sw, sx0 + scaleX);
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(sw - 1, Math.floor(sx1));

      let sum = 0;
      let count = 0;
      for (let y = iy0; y <= iy1; y++) {
        const row = y * sw;
        for (let x = ix0; x <= ix1; x++) {
          sum += src[row + x];
          count++;
        }
      }
      dst[dy * dw + dx] = count > 0 ? sum / count : 0;
    }
  }
  return dst;
}

function bitsToHex64(bits: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    const nibble =
      (bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3];
    hex += nibble.toString(16);
  }
  return hex;
}

export function hammingDistanceHex64(hexA: string, hexB: string): number {
  let dist = 0;
  const len = Math.min(hexA.length, hexB.length);
  for (let i = 0; i < len; i++) {
    let x = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/**
 * 64-bit Difference Hash (dHash) over a 9x8 downsampled luminance grid.
 */
export function computeDHashHex(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string {
  const lum = extractLuminance(rgba, width, height);
  const grid = resizeGray(lum, width, height, 9, 8);
  const bits = new Uint8Array(64);
  let idx = 0;
  for (let y = 0; y < 8; y++) {
    const row = y * 9;
    for (let x = 0; x < 8; x++) {
      bits[idx++] = grid[row + x] < grid[row + x + 1] ? 1 : 0;
    }
  }
  return bitsToHex64(bits);
}

const PHASH_COS = (() => {
  const n = 32;
  const table = new Float64Array(n * n);
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      table[k * n + i] = Math.cos(((2 * i + 1) * k * Math.PI) / (2 * n));
    }
  }
  return table;
})();

/**
 * 64-bit Perceptual Hash (pHash):
 * 32x32 luminance -> 2D DCT-II -> top-left 8x8 low-frequency block -> median thresholding.
 */
export function computePHashHex(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string {
  const lum = extractLuminance(rgba, width, height);
  const grid = resizeGray(lum, width, height, 32, 32);

  // Separable 1D DCT on rows (only need first 8 frequency columns)
  const temp = new Float64Array(32 * 8);
  for (let y = 0; y < 32; y++) {
    const rowOffset = y * 32;
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      const cosOffset = u * 32;
      for (let x = 0; x < 32; x++) {
        sum += grid[rowOffset + x] * PHASH_COS[cosOffset + x];
      }
      const alpha = u === 0 ? Math.SQRT1_2 : 1;
      temp[y * 8 + u] = sum * alpha * 0.25;
    }
  }

  // Separable 1D DCT on columns (first 8 rows x 8 cols)
  const dct8x8 = new Float64Array(64);
  for (let v = 0; v < 8; v++) {
    const cosOffset = v * 32;
    const alphaV = v === 0 ? Math.SQRT1_2 : 1;
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 32; y++) {
        sum += temp[y * 8 + u] * PHASH_COS[cosOffset + y];
      }
      dct8x8[v * 8 + u] = sum * alphaV * 0.25;
    }
  }

  // Compute median of the 63 AC coefficients (excluding DC at [0])
  const acSorted = Array.from(dct8x8.subarray(1)).sort((a, b) => a - b);
  const median = acSorted[31]; // middle of 63 items

  const bits = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    bits[i] = dct8x8[i] > median ? 1 : 0;
  }
  return bitsToHex64(bits);
}

/**
 * Computes Structural Similarity Index (SSIM) over 8x8 non-overlapping luminance windows
 * using standard Wang et al. constants C1 = (0.01 * 255)^2, C2 = (0.03 * 255)^2.
 */
export function computeSsim(
  rgbaA: Uint8ClampedArray,
  rgbaB: Uint8ClampedArray,
  width: number,
  height: number
): number {
  const lumA = extractLuminance(rgbaA, width, height);
  const lumB = extractLuminance(rgbaB, width, height);

  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const win = 8;

  if (width < win || height < win) {
    return 1;
  }

  let ssimSum = 0;
  let winCount = 0;

  for (let y0 = 0; y0 + win <= height; y0 += win) {
    for (let x0 = 0; x0 + win <= width; x0 += win) {
      let sumA = 0;
      let sumB = 0;
      const n = win * win;

      for (let dy = 0; dy < win; dy++) {
        const row = (y0 + dy) * width + x0;
        for (let dx = 0; dx < win; dx++) {
          sumA += lumA[row + dx];
          sumB += lumB[row + dx];
        }
      }

      const muA = sumA / n;
      const muB = sumB / n;

      let varA = 0;
      let varB = 0;
      let covAB = 0;

      for (let dy = 0; dy < win; dy++) {
        const row = (y0 + dy) * width + x0;
        for (let dx = 0; dx < win; dx++) {
          const da = lumA[row + dx] - muA;
          const db = lumB[row + dx] - muB;
          varA += da * da;
          varB += db * db;
          covAB += da * db;
        }
      }

      varA /= n - 1;
      varB /= n - 1;
      covAB /= n - 1;

      const num = (2 * muA * muB + C1) * (2 * covAB + C2);
      const den = (muA * muA + muB * muB + C1) * (varA + varB + C2);
      ssimSum += den > 0 ? num / den : 1;
      winCount++;
    }
  }

  return winCount > 0 ? Math.max(0, Math.min(1, ssimSum / winCount)) : 1;
}

export function compareHashes(
  origRgba: Uint8ClampedArray,
  procRgba: Uint8ClampedArray,
  width: number,
  height: number
): { pHash: HashDiagnostic; dHash: HashDiagnostic } {
  const origP = computePHashHex(origRgba, width, height);
  const procP = computePHashHex(procRgba, width, height);
  const pDist = hammingDistanceHex64(origP, procP);

  const origD = computeDHashHex(origRgba, width, height);
  const procD = computeDHashHex(procRgba, width, height);
  const dDist = hammingDistanceHex64(origD, procD);

  return {
    pHash: {
      originalHex: origP,
      processedHex: procP,
      hammingDistance: pDist,
      similarityPercent: ((64 - pDist) / 64) * 100,
    },
    dHash: {
      originalHex: origD,
      processedHex: procD,
      hammingDistance: dDist,
      similarityPercent: ((64 - dDist) / 64) * 100,
    },
  };
}
