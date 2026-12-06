import { crc32, encodeLatin1 } from '@/src/lib/metadata/binaryUtils';

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(encodeLatin1(type), 4);
  chunk.set(data, 8);
  const crc = crc32(chunk, 4, 8 + data.length);
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Encodes a fresh ImageData pixel buffer directly into a clean, minimal PNG (IHDR + IDAT + IEND)
 * with zero ancillary metadata. Automatically uses 24-bit RGB when no pixels are transparent,
 * and picks the minimum-entropy PNG scanline filter (None/Sub/Up/Avg/Paeth) per row.
 */
export async function encodeFreshPngBuffer(
  imageData: ImageData,
  hasTransparentPixels: boolean
): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;

  const { width, height, data } = imageData;
  const bpp = hasTransparentPixels ? 4 : 3;
  const colorType = hasTransparentPixels ? 6 : 2;
  const rowBytes = width * bpp;

  // Build filtered scanlines: (rowBytes + 1) * height
  const rawFiltered = new Uint8Array((rowBytes + 1) * height);
  const prevRow = new Uint8Array(rowBytes);
  const currRow = new Uint8Array(rowBytes);

  // Scratch buffers for the 5 PNG filters
  const cand0 = new Uint8Array(rowBytes);
  const cand1 = new Uint8Array(rowBytes);
  const cand2 = new Uint8Array(rowBytes);
  const cand3 = new Uint8Array(rowBytes);
  const cand4 = new Uint8Array(rowBytes);

  for (let y = 0; y < height; y++) {
    const srcRowStart = y * width * 4;
    if (bpp === 4) {
      currRow.set(data.subarray(srcRowStart, srcRowStart + rowBytes));
    } else {
      let di = 0;
      for (let x = 0; x < width; x++) {
        const si = srcRowStart + x * 4;
        currRow[di++] = data[si];
        currRow[di++] = data[si + 1];
        currRow[di++] = data[si + 2];
      }
    }

    let score0 = 0;
    let score1 = 0;
    let score2 = 0;
    let score3 = 0;
    let score4 = 0;

    for (let i = 0; i < rowBytes; i++) {
      const raw = currRow[i];
      const a = i >= bpp ? currRow[i - bpp] : 0;
      const b = prevRow[i];
      const c = i >= bpp ? prevRow[i - bpp] : 0;

      // 0: None
      cand0[i] = raw;
      score0 += raw < 128 ? raw : 256 - raw;

      // 1: Sub
      const v1 = (raw - a) & 0xff;
      cand1[i] = v1;
      score1 += v1 < 128 ? v1 : 256 - v1;

      // 2: Up
      const v2 = (raw - b) & 0xff;
      cand2[i] = v2;
      score2 += v2 < 128 ? v2 : 256 - v2;

      // 3: Average
      const v3 = (raw - ((a + b) >> 1)) & 0xff;
      cand3[i] = v3;
      score3 += v3 < 128 ? v3 : 256 - v3;

      // 4: Paeth
      const v4 = (raw - paethPredictor(a, b, c)) & 0xff;
      cand4[i] = v4;
      score4 += v4 < 128 ? v4 : 256 - v4;
    }

    let bestType = 0;
    let bestScore = score0;
    let bestRow = cand0;

    if (score1 < bestScore) {
      bestScore = score1;
      bestType = 1;
      bestRow = cand1;
    }
    if (score2 < bestScore) {
      bestScore = score2;
      bestType = 2;
      bestRow = cand2;
    }
    if (score3 < bestScore) {
      bestScore = score3;
      bestType = 3;
      bestRow = cand3;
    }
    if (score4 < bestScore) {
      bestType = 4;
      bestRow = cand4;
    }

    const outOffset = y * (rowBytes + 1);
    rawFiltered[outOffset] = bestType;
    rawFiltered.set(bestRow, outOffset + 1);

    prevRow.set(currRow);
  }

  try {
    const cs = new CompressionStream('deflate');
    const stream = new Blob([rawFiltered]).stream().pipeThrough(cs);
    const compressedBuf = await new Response(stream).arrayBuffer();
    const idatPayload = new Uint8Array(compressedBuf);

    // PNG Signature
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    // IHDR (13 bytes)
    const ihdrData = new Uint8Array(13);
    const ihdrView = new DataView(ihdrData.buffer);
    ihdrView.setUint32(0, width, false);
    ihdrView.setUint32(4, height, false);
    ihdrData[8] = 8; // bit depth
    ihdrData[9] = colorType;
    ihdrData[10] = 0; // compression
    ihdrData[11] = 0; // filter
    ihdrData[12] = 0; // interlace

    const ihdr = makeChunk('IHDR', ihdrData);
    const idat = makeChunk('IDAT', idatPayload);
    const iend = makeChunk('IEND', new Uint8Array(0));

    const out = new Uint8Array(sig.length + ihdr.length + idat.length + iend.length);
    let pos = 0;
    out.set(sig, pos);
    pos += sig.length;
    out.set(ihdr, pos);
    pos += ihdr.length;
    out.set(idat, pos);
    pos += idat.length;
    out.set(iend, pos);

    return out;
  } catch {
    return null;
  }
}
