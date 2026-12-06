import type {
  AiAssessment,
  AiParamSummary,
  AiSignal,
  C2paClaimInfo,
  ImageFormat,
  MetadataEntry,
} from '@/src/types/metadata';

const AI_DIMENSIONS = new Set([
  '512x512',
  '512x768',
  '768x512',
  '768x768',
  '1024x1024',
  '896x1152',
  '1152x896',
  '832x1216',
  '1216x832',
  '768x1344',
  '1344x768',
  '1024x1536',
  '1536x1024',
  '1408x768',
  '768x1408',
  '1024x1792',
  '1792x1024',
  '1456x816',
  '816x1456',
]);

const KNOWN_AI_SOFTWARE = [
  'comfyui',
  'automatic1111',
  'stable diffusion',
  'invokeai',
  'novelai',
  'midjourney',
  'dall-e',
  'openai',
  'firefly',
  'imagen',
  'google ai',
  'flux',
  'fooocus',
  'swarmui',
  'leonardo',
  'diffusers',
  'gradio',
  'civitai',
  'ideogram',
];

const KNOWN_CAMERA_MAKES = [
  'apple',
  'canon',
  'nikon',
  'sony',
  'fujifilm',
  'leica',
  'olympus',
  'om digital',
  'panasonic',
  'lumix',
  'hasselblad',
  'google',
  'samsung',
  'ricoh',
  'pentax',
  'dji',
  'gopro',
];

export interface PixelForensicStats {
  flatPatchRatio: number; // 0..1 proportion of hyper-smooth 4x4 patches
  meanHighFreqResidual: number; // average Laplacian residual magnitude
  chromaCrossCorr: number; // R-G / G-B local residual correlation
}

export function computePixelForensicStats(
  imageData: ImageData
): PixelForensicStats {
  const { width, height, data } = imageData;
  if (width < 16 || height < 16) {
    return { flatPatchRatio: 0, meanHighFreqResidual: 0, chromaCrossCorr: 0 };
  }

  // Sample up to 96x96 grid across the image for fast deterministic analysis
  const stepX = Math.max(1, Math.floor(width / 96));
  const stepY = Math.max(1, Math.floor(height / 96));

  let residualSum = 0;
  let residualCount = 0;
  let flatCount = 0;
  let patchCount = 0;

  let corrNum = 0;
  let corrDenA = 0;
  let corrDenB = 0;

  for (let y = 1; y < height - 1; y += stepY) {
    for (let x = 1; x < width - 1; x += stepX) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] < 128) continue;

      const lum = (r: number, g: number, b: number) =>
        0.299 * r + 0.587 * g + 0.114 * b;

      const cL = lum(data[idx], data[idx + 1], data[idx + 2]);
      const up = ((y - 1) * width + x) * 4;
      const dn = ((y + 1) * width + x) * 4;
      const lf = (y * width + (x - 1)) * 4;
      const rt = (y * width + (x + 1)) * 4;

      const avgNeighbor =
        (lum(data[up], data[up + 1], data[up + 2]) +
          lum(data[dn], data[dn + 1], data[dn + 2]) +
          lum(data[lf], data[lf + 1], data[lf + 2]) +
          lum(data[rt], data[rt + 1], data[rt + 2])) /
        4;

      const lap = Math.abs(cL - avgNeighbor);
      residualSum += lap;
      residualCount++;

      // Local smoothness check
      if (lap < 0.75) flatCount++;
      patchCount++;

      // Channel residual correlation (R-G vs B-G horizontal diff)
      const rg = data[idx] - data[idx + 1] - (data[lf] - data[lf + 1]);
      const bg = data[idx + 2] - data[idx + 1] - (data[lf + 2] - data[lf + 1]);
      corrNum += rg * bg;
      corrDenA += rg * rg;
      corrDenB += bg * bg;
    }
  }

  const meanHighFreqResidual = residualCount > 0 ? residualSum / residualCount : 0;
  const flatPatchRatio = patchCount > 0 ? flatCount / patchCount : 0;
  const denom = Math.sqrt(corrDenA * corrDenB);
  const chromaCrossCorr = denom > 0 ? corrNum / denom : 0;

  return {
    flatPatchRatio,
    meanHighFreqResidual,
    chromaCrossCorr,
  };
}

export function estimateAiLikelihood(params: {
  format: ImageFormat;
  width: number;
  height: number;
  entries: MetadataEntry[];
  aiParams: AiParamSummary[];
  c2paClaims: C2paClaimInfo[];
  softwareSignatures: string[];
  pixelStats?: PixelForensicStats;
}): AiAssessment {
  const signals: AiSignal[] = [];
  let score = 50; // Neutral baseline prior to evidence
  let deterministicStrength = 0; // Tracks strong provenance/metadata evidence

  // 1. C2PA Content Credentials
  for (const claim of params.c2paClaims) {
    const dst = claim.digitalSourceType?.toLowerCase() ?? '';
    if (dst.includes('trainedalgorithmicmedia') || dst.includes('algorithmic')) {
      signals.push({
        id: `c2pa-ai-${claim.source}`,
        title: 'C2PA Trained Algorithmic Media Claim',
        category: 'Provenance',
        impact: 48,
        direction: 'ai',
        detail: `C2PA manifest explicitly declares digitalSourceType "${claim.digitalSourceType}".`,
        evidence: [claim.claimGenerator, claim.digitalSourceType].filter(Boolean).join(' · '),
      });
      score += 48;
      deterministicStrength += 3;
    } else if (dst.includes('digitalcapture')) {
      signals.push({
        id: `c2pa-cam-${claim.source}`,
        title: 'C2PA Digital Capture Provenance',
        category: 'Provenance',
        impact: -42,
        direction: 'camera',
        detail: 'C2PA manifest declares physical digital camera capture.',
        evidence: [claim.claimGenerator, claim.digitalSourceType].filter(Boolean).join(' · '),
      });
      score -= 42;
      deterministicStrength += 3;
    } else {
      const genLower = (claim.claimGenerator ?? '').toLowerCase();
      const isAiGen = KNOWN_AI_SOFTWARE.some((s) => genLower.includes(s));
      if (isAiGen) {
        signals.push({
          id: `c2pa-gen-${claim.source}`,
          title: 'C2PA AI Generator Signature',
          category: 'Provenance',
          impact: 45,
          direction: 'ai',
          detail: `C2PA claim generator identifies an AI synthesis platform.`,
          evidence: claim.claimGenerator ?? claim.source,
        });
        score += 45;
        deterministicStrength += 3;
      } else {
        signals.push({
          id: `c2pa-present-${claim.source}`,
          title: 'C2PA Manifest Present',
          category: 'Provenance',
          impact: 0,
          direction: 'neutral',
          detail: 'Content Credentials JUMBF box detected in file container.',
          evidence: claim.claimGenerator ?? claim.source,
        });
      }
    }
  }

  // 2. XMP DigitalSourceType (outside C2PA box)
  const xmpDst = params.entries.find((e) =>
    e.key.toLowerCase().includes('digitalsourcetype')
  );
  if (xmpDst && !params.c2paClaims.some((c) => c.digitalSourceType)) {
    const val = xmpDst.value.toLowerCase();
    if (val.includes('trainedalgorithmicmedia') || val.includes('algorithmic')) {
      signals.push({
        id: 'xmp-dst-ai',
        title: 'IPTC/XMP DigitalSourceType: AI Media',
        category: 'Provenance',
        impact: 45,
        direction: 'ai',
        detail: 'Embedded XMP DigitalSourceType specifies trained algorithmic generation.',
        evidence: xmpDst.value,
      });
      score += 45;
      deterministicStrength += 3;
    }
  }

  // 3. Explicit AI Generation Parameters (A1111, ComfyUI, InvokeAI, Midjourney, NovelAI)
  if (params.aiParams.length > 0) {
    const primary = params.aiParams[0];
    signals.push({
      id: 'ai-params-present',
      title: `${primary.tool} Generation Parameters Embedded`,
      category: 'AI Parameters',
      impact: 48,
      direction: 'ai',
      detail: 'Diffusion sampler settings, seed, or prompt graph found inside image metadata.',
      evidence: [
        primary.model ? `Model: ${primary.model}` : null,
        primary.sampler ? `Sampler: ${primary.sampler}` : null,
        primary.steps ? `Steps: ${primary.steps}` : null,
        primary.seed ? `Seed: ${primary.seed}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || primary.rawText.slice(0, 120),
    });
    score += 48;
    deterministicStrength += 3;
  }

  // 4. Software Signatures
  const aiSoftMatches = params.softwareSignatures.filter((s) =>
    KNOWN_AI_SOFTWARE.some((kw) => s.toLowerCase().includes(kw))
  );
  if (aiSoftMatches.length > 0 && params.aiParams.length === 0) {
    signals.push({
      id: 'software-ai-match',
      title: 'AI Tooling Software Signature',
      category: 'Software',
      impact: 35,
      direction: 'ai',
      detail: 'Software metadata tag matches a known generative AI pipeline or encoder.',
      evidence: aiSoftMatches.join(', '),
    });
    score += 35;
    deterministicStrength += 2;
  }

  // 5. Camera Hardware & Exposure EXIF Signals
  const makeEntry = params.entries.find((e) => e.key === 'Make');
  const modelEntry = params.entries.find((e) => e.key === 'Model');
  const exposureTags = params.entries.filter((e) =>
    ['ExposureTime', 'FNumber', 'ISOSpeedRatings', 'FocalLength', 'LensModel'].includes(e.key)
  );

  const makeLower = (makeEntry?.value ?? '').toLowerCase();
  const isKnownCamera = KNOWN_CAMERA_MAKES.some((m) => makeLower.includes(m));

  if ((makeEntry || modelEntry) && exposureTags.length >= 2) {
    const impact = isKnownCamera ? -38 : -28;
    signals.push({
      id: 'camera-exif-complete',
      title: 'Camera Hardware & Optical Exposure Telemetry',
      category: 'Provenance',
      impact,
      direction: 'camera',
      detail: 'Consistent physical camera make/model paired with optical exposure metadata.',
      evidence: [
        [makeEntry?.value, modelEntry?.value].filter(Boolean).join(' '),
        exposureTags.slice(0, 3).map((t) => `${t.key}: ${t.value}`).join(' · '),
      ]
        .filter(Boolean)
        .join(' — '),
    });
    score += impact;
    deterministicStrength += 2;
  } else if (params.entries.length === 0 && params.aiParams.length === 0 && params.c2paClaims.length === 0) {
    signals.push({
      id: 'metadata-absent',
      title: 'No Camera or Provenance Metadata Found',
      category: 'Structural',
      impact: 6,
      direction: 'neutral',
      detail:
        'Image contains zero EXIF, XMP, or IPTC records. Common for both AI exports and social-media stripped photos.',
      evidence: `${params.format.toUpperCase()} container · 0 metadata tags`,
    });
    score += 6;
  }

  // 6. Standard Diffusion Resolution Fingerprint
  const dimKey = `${params.width}x${params.height}`;
  if (AI_DIMENSIONS.has(dimKey)) {
    const impact = 14;
    signals.push({
      id: 'ai-dimension-match',
      title: 'Standard Generative Latent Grid Resolution',
      category: 'Structural',
      impact,
      direction: 'ai',
      detail: 'Exact pixel dimensions align with standard diffusion model base/bucket outputs.',
      evidence: `${params.width} × ${params.height} px`,
    });
    score += impact;
  } else if (
    params.width > 0 &&
    params.height > 0 &&
    params.width % 64 === 0 &&
    params.height % 64 === 0 &&
    params.width >= 512 &&
    params.height >= 512 &&
    params.width <= 2048 &&
    params.height <= 2048
  ) {
    signals.push({
      id: 'divisible-64-dim',
      title: 'Latent-Aligned 64px Multiple Dimensions',
      category: 'Structural',
      impact: 8,
      direction: 'ai',
      detail: 'Both dimensions are exact multiples of 64 px, typical of latent diffusion outputs.',
      evidence: `${params.width} × ${params.height} px`,
    });
    score += 8;
  }

  // 7. Pixel Statistical Forensics (only light calibrated weight — never falsely overconfident)
  if (params.pixelStats) {
    const { flatPatchRatio, meanHighFreqResidual, chromaCrossCorr } = params.pixelStats;
    if (flatPatchRatio > 0.42 && meanHighFreqResidual < 3.2) {
      signals.push({
        id: 'pixel-smoothness',
        title: 'Low Sensor Micro-Noise / Smooth Gradient Profile',
        category: 'Pixel Forensics',
        impact: 10,
        direction: 'ai',
        detail:
          'High proportion of low-residual patches suggests synthetic or heavily denoised rendering rather than raw sensor shot noise.',
        evidence: `Smooth patches: ${(flatPatchRatio * 100).toFixed(1)}% · Mean residual: ${meanHighFreqResidual.toFixed(2)}`,
      });
      score += 10;
    } else if (meanHighFreqResidual > 6.5 && flatPatchRatio < 0.22) {
      signals.push({
        id: 'pixel-sensor-noise',
        title: 'Natural High-Frequency Micro-Texture & Noise',
        category: 'Pixel Forensics',
        impact: -8,
        direction: 'camera',
        detail:
          'Fine-grained pixel residual variance is consistent with optical capture or photographic grain.',
        evidence: `Smooth patches: ${(flatPatchRatio * 100).toFixed(1)}% · Mean residual: ${meanHighFreqResidual.toFixed(2)}`,
      });
      score -= 8;
    }

    if (Math.abs(chromaCrossCorr) > 0.85) {
      signals.push({
        id: 'pixel-chroma-corr',
        title: 'High Inter-Channel Chroma Residual Correlation',
        category: 'Pixel Forensics',
        impact: 5,
        direction: 'ai',
        detail: 'RGB residual deltas show strong cross-channel coupling.',
        evidence: `Channel correlation: ${chromaCrossCorr.toFixed(3)}`,
      });
      score += 5;
    }
  }

  // Clamp score thoughtfully based on whether deterministic proof exists
  let likelihoodPercent = Math.round(Math.max(4, Math.min(99, score)));
  if (deterministicStrength >= 3 && score >= 85) {
    likelihoodPercent = Math.min(99, Math.max(92, likelihoodPercent));
  } else if (deterministicStrength === 0) {
    // Without deterministic metadata, cap heuristic range so we never claim false certainty
    likelihoodPercent = Math.max(18, Math.min(78, likelihoodPercent));
  }

  let confidence: 'High' | 'Medium' | 'Low' = 'Low';
  if (deterministicStrength >= 3) confidence = 'High';
  else if (deterministicStrength >= 1 || signals.length >= 3) confidence = 'Medium';

  let verdict: AiAssessment['verdict'] = 'Uncertain / Inconclusive';
  if (deterministicStrength >= 3 && likelihoodPercent >= 80) {
    verdict = 'Confirmed AI Metadata';
  } else if (likelihoodPercent >= 65) {
    verdict = 'Likely AI-Generated';
  } else if (deterministicStrength >= 2 && likelihoodPercent <= 30) {
    verdict = 'Camera Metadata Present';
  } else if (likelihoodPercent <= 35) {
    verdict = 'Likely Authentic Capture';
  }

  const summary =
    verdict === 'Confirmed AI Metadata'
      ? 'Explicit generative AI provenance or diffusion parameters were detected inside the file.'
      : verdict === 'Likely AI-Generated'
      ? 'Structural dimensions, software traces, or pixel statistics align with generative synthesis.'
      : verdict === 'Camera Metadata Present'
      ? 'Physical camera optical and hardware EXIF tags are present with no generative markers.'
      : verdict === 'Likely Authentic Capture'
      ? 'No AI provenance markers found; pixel and structural characteristics resemble natural capture.'
      : 'No definitive AI or camera provenance metadata remains; estimation relies on weak structural cues.';

  return {
    likelihoodPercent,
    confidence,
    verdict,
    summary,
    signals,
  };
}
