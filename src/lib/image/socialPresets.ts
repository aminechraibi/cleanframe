import type { SocialBackdrop, SocialFitMode, SocialSizePreset } from '@/src/types/metadata';

export const SOCIAL_SIZE_PRESETS: SocialSizePreset[] = [
  {
    id: 'original',
    platform: 'Original',
    label: 'Original Size',
    width: 0,
    height: 0,
    ratio: 'Native',
    category: 'native',
  },
  {
    id: 'ig-story',
    platform: 'Instagram / TikTok',
    label: 'Story / Reels',
    width: 1080,
    height: 1920,
    ratio: '9:16',
    category: 'vertical',
  },
  {
    id: 'fb-post',
    platform: 'Facebook',
    label: 'Facebook Post',
    width: 1200,
    height: 630,
    ratio: '1.91:1',
    category: 'landscape',
  },
  {
    id: 'ig-square',
    platform: 'Instagram',
    label: 'Square Post',
    width: 1080,
    height: 1080,
    ratio: '1:1',
    category: 'square',
  },
  {
    id: 'ig-portrait',
    platform: 'Instagram',
    label: 'Portrait Post',
    width: 1080,
    height: 1350,
    ratio: '4:5',
    category: 'portrait',
  },
  {
    id: 'x-post',
    platform: 'X / Twitter',
    label: 'X Feed Post',
    width: 1600,
    height: 900,
    ratio: '16:9',
    category: 'landscape',
  },
  {
    id: 'linkedin-post',
    platform: 'LinkedIn',
    label: 'LinkedIn Post',
    width: 1200,
    height: 627,
    ratio: '1.91:1',
    category: 'landscape',
  },
  {
    id: 'yt-thumb',
    platform: 'YouTube',
    label: 'Video Thumbnail',
    width: 1280,
    height: 720,
    ratio: '16:9',
    category: 'landscape',
  },
  {
    id: 'fb-cover',
    platform: 'Facebook',
    label: 'Facebook Cover',
    width: 820,
    height: 312,
    ratio: '2.63:1',
    category: 'landscape',
  },
  {
    id: 'pinterest-pin',
    platform: 'Pinterest',
    label: 'Standard Pin',
    width: 1000,
    height: 1500,
    ratio: '2:3',
    category: 'portrait',
  },
  {
    id: 'custom',
    platform: 'Custom',
    label: 'Custom Size',
    width: 1080,
    height: 1080,
    ratio: 'Custom',
    category: 'custom',
  },
];

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Extracts a clean, visually representative dominant color from a canvas
 * using quantized 5-bit color bucketing weighted slightly toward chroma over flat extremes.
 */
export function extractDominantColor(sourceCanvas: HTMLCanvasElement): string {
  const sampleSize = 48;
  const sample = document.createElement('canvas');
  sample.width = sampleSize;
  sample.height = sampleSize;
  const sCtx = sample.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return '#1e293b';

  sCtx.drawImage(sourceCanvas, 0, 0, sampleSize, sampleSize);
  const { data } = sCtx.getImageData(0, 0, sampleSize, sampleSize);

  const buckets = new Map<
    number,
    { weight: number; rSum: number; gSum: number; bSum: number; count: number }
  >();

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    // Slight preference for mid-tones & subtle color over pure #000/#fff borders
    const extremePenalty = maxC < 18 || minC > 240 ? 0.55 : 1;
    const weight = (1 + chroma / 180) * extremePenalty;

    const existing = buckets.get(key);
    if (existing) {
      existing.weight += weight;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.count += 1;
    } else {
      buckets.set(key, { weight, rSum: r, gSum: g, bSum: b, count: 1 });
    }
  }

  let best: { weight: number; rSum: number; gSum: number; bSum: number; count: number } | null =
    null;
  for (const entry of buckets.values()) {
    if (!best || entry.weight > best.weight) {
      best = entry;
    }
  }

  if (!best || best.count === 0) return '#1e293b';
  return rgbToHex(best.rSum / best.count, best.gSum / best.count, best.bSum / best.count);
}

export function renderImageToTargetCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number,
  fitMode: SocialFitMode,
  backdrop: SocialBackdrop,
  customColor = '#334155'
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = targetWidth;
  out.height = targetHeight;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to create 2D context for resize.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;

  if (fitMode === 'cover') {
    const scale = Math.max(targetWidth / sw, targetHeight / sh);
    const drawW = sw * scale;
    const drawH = sh * scale;
    const dx = (targetWidth - drawW) / 2;
    const dy = (targetHeight - drawH) / 2;
    ctx.drawImage(sourceCanvas, dx, dy, drawW, drawH);
    return out;
  }

  // Contain mode: draw backdrop first
  if (backdrop === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else if (backdrop === 'black') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else if (backdrop === 'dominant') {
    ctx.fillStyle = extractDominantColor(sourceCanvas);
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else if (backdrop === 'custom') {
    ctx.fillStyle = /^#[0-9a-fA-F]{6}$/.test(customColor) ? customColor : '#334155';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else if (backdrop === 'blur') {
    const bgScale = Math.max(targetWidth / sw, targetHeight / sh);
    const bgW = sw * bgScale;
    const bgH = sh * bgScale;
    const bgX = (targetWidth - bgW) / 2;
    const bgY = (targetHeight - bgH) / 2;
    ctx.save();
    ctx.filter = 'blur(28px) brightness(0.85)';
    ctx.drawImage(sourceCanvas, bgX - 24, bgY - 24, bgW + 48, bgH + 48);
    ctx.restore();
  }

  const scale = Math.min(targetWidth / sw, targetHeight / sh);
  const drawW = sw * scale;
  const drawH = sh * scale;
  const dx = (targetWidth - drawW) / 2;
  const dy = (targetHeight - drawH) / 2;
  ctx.drawImage(sourceCanvas, dx, dy, drawW, drawH);

  return out;
}

export async function copyCanvasAsCleanPng(canvas: HTMLCanvasElement): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('Clipboard image copying is not supported in this browser.');
  }
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to create PNG for clipboard.'))),
      'image/png'
    );
  });
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}
