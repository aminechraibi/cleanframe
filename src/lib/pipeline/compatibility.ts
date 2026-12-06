import type { CompatibilityContext, CompatibilityIssue } from '@/src/types/pipeline';

/**
 * Automatically detects incompatible settings and redundant processing stages.
 */
export function analyzePipelineCompatibility(
  ctx: CompatibilityContext
): CompatibilityIssue[] {
  const issues: CompatibilityIssue[] = [];
  const { pipeline, targetFormat, qualityMode, quality, analysis } = ctx;

  const anyTransformActive =
    pipeline.masterEnabled &&
    (pipeline.subpixelGeo.enabled ||
      pipeline.dctPerturb.enabled ||
      pipeline.lowAmpNoise.enabled ||
      pipeline.adaptiveDither.enabled);

  // 1. Strict Lossless Mode incompatibilities
  if (pipeline.strictLossless) {
    if (targetFormat !== 'png') {
      issues.push({
        id: 'strict-lossless-format',
        severity: 'error',
        title: 'Strict Lossless Mode requires PNG output',
        detail: `${targetFormat.toUpperCase()} applies lossy compression by default. Switch export format to PNG or disable Strict Lossless Mode.`,
        fixLabel: 'Switch to PNG',
        applyFix: (prev) => ({
          pipeline: prev,
          targetFormat: 'png',
        }),
      });
    }

    if (anyTransformActive) {
      issues.push({
        id: 'strict-lossless-transforms',
        severity: 'error',
        title: 'Strict Lossless Mode conflicts with pixel/frequency transforms',
        detail:
          'Geometric, DCT, noise, and dithering stages alter pixel values. Disable transform stages or turn off Strict Lossless Mode.',
        fixLabel: 'Turn Off Transforms',
        applyFix: (prev) => ({
          pipeline: {
            ...prev,
            masterEnabled: false,
          },
        }),
      });
    }
  }

  // 2. Redundant Noise + Dithering overlap
  if (
    !pipeline.strictLossless &&
    pipeline.masterEnabled &&
    pipeline.lowAmpNoise.enabled &&
    pipeline.adaptiveDither.enabled
  ) {
    issues.push({
      id: 'redundant-noise-dither',
      severity: 'warning',
      title: 'Overlapping Pixel Stages: Low-Amplitude Noise + Adaptive Dithering',
      detail:
        'Both stages operate on fine least-significant pixel levels. The pipeline automatically scales dithering strength to avoid double-grain buildup.',
      fixLabel: 'Use Dithering Only',
      applyFix: (prev) => ({
        pipeline: {
          ...prev,
          lowAmpNoise: { ...prev.lowAmpNoise, enabled: false },
        },
      }),
    });
  }

  // 3. Low-quality JPEG overwriting subtle LSB dithering / noise / weak DCT
  const effectiveQuality = qualityMode === 'custom' ? quality : 0.85;
  if (
    !pipeline.strictLossless &&
    targetFormat === 'jpeg' &&
    effectiveQuality < 0.8 &&
    pipeline.masterEnabled &&
    (pipeline.adaptiveDither.enabled ||
      (pipeline.lowAmpNoise.enabled && pipeline.lowAmpNoise.intensity < 30))
  ) {
    issues.push({
      id: 'jpeg-overwrites-lsb',
      severity: 'warning',
      title: 'JPEG Quantization May Erase Subtle Pixel Dithering',
      detail:
        'Exporting below 80% JPEG quality quantizes high-frequency LSB dithering and light noise. Increase JPEG quality or use PNG/WebP.',
      fixLabel: 'Use WebP',
      applyFix: (prev) => ({
        pipeline: prev,
        targetFormat: 'webp',
      }),
    });
  }

  // 4. Master switch ON, but no stages toggled ON
  if (
    pipeline.masterEnabled &&
    !pipeline.subpixelGeo.enabled &&
    !pipeline.dctPerturb.enabled &&
    !pipeline.lowAmpNoise.enabled &&
    !pipeline.adaptiveDither.enabled
  ) {
    issues.push({
      id: 'master-no-stages',
      severity: 'info',
      title: 'Master Switch Active with No Transform Stages Enabled',
      detail:
        'Only metadata cleaning and pixel-buffer reconstruction will run until at least one processing stage is switched ON.',
    });
  }

  // 5. Alpha transparency + JPEG
  if (analysis.hasAlpha && targetFormat === 'jpeg') {
    issues.push({
      id: 'alpha-jpeg-flatten',
      severity: 'info',
      title: 'Alpha Channel Flattened for JPEG',
      detail:
        'Original image contains transparency. JPEG does not support alpha and will composite transparent pixels onto the selected backdrop.',
      fixLabel: 'Use PNG',
      applyFix: (prev) => ({
        pipeline: prev,
        targetFormat: 'png',
      }),
    });
  }

  return issues;
}
