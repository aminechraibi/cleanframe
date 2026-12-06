import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Dices,
  Info,
  Lock,
  Play,
  Shield,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  CleanOptions,
  CleanedResult,
  ImageAnalysisResult,
  ImageFormat,
} from '@/src/types/metadata';
import type { PipelineConfig } from '@/src/types/pipeline';
import { analyzePipelineCompatibility } from '@/src/lib/pipeline/compatibility';

interface ProcessingPipelinePanelProps {
  analysis: ImageAnalysisResult;
  options: CleanOptions;
  onChangeOptions: (next: CleanOptions) => void;
  onRunPipeline: () => void;
  isCleaning: boolean;
  cleanedResult: CleanedResult | null;
}

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  disabled = false,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      checked
        ? 'bg-blue-600 border-blue-600'
        : 'bg-slate-200 border-slate-300 hover:bg-slate-300'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
        checked ? 'translate-x-5.5' : 'translate-x-1'
      }`}
    />
  </button>
);

export const ProcessingPipelinePanel: React.FC<ProcessingPipelinePanelProps> = ({
  analysis,
  options,
  onChangeOptions,
  onRunPipeline,
  isCleaning,
  cleanedResult,
}) => {
  const { pipeline } = options;

  const updatePipeline = (patch: Partial<PipelineConfig>) => {
    onChangeOptions({
      ...options,
      pipeline: {
        ...pipeline,
        ...patch,
      },
    });
  };

  const issues = useMemo(
    () =>
      analyzePipelineCompatibility({
        pipeline,
        targetFormat: options.targetFormat,
        qualityMode: options.qualityMode,
        quality: options.quality,
        analysis,
      }),
    [pipeline, options.targetFormat, options.qualityMode, options.quality, analysis]
  );

  const transformsLockedOut = pipeline.strictLossless || !pipeline.masterEnabled;
  const diagnostics = cleanedResult?.diagnostics;

  const randomizeSeed = () => {
    const nextSeed = Math.floor(100000 + Math.random() * 89999999);
    updatePipeline({ seed: nextSeed });
  };

  const toggleStrictLossless = (nextStrict: boolean) => {
    if (nextStrict) {
      onChangeOptions({
        ...options,
        targetFormat: 'png',
        pipeline: {
          ...pipeline,
          strictLossless: true,
          masterEnabled: false,
        },
      });
    } else {
      updatePipeline({ strictLossless: false });
    }
  };

  const toggleMasterSwitch = (nextMaster: boolean) => {
    if (nextMaster && pipeline.strictLossless) {
      updatePipeline({
        strictLossless: false,
        masterEnabled: true,
      });
    } else {
      updatePipeline({ masterEnabled: nextMaster });
    }
  };

  const formatEngineLabel = (
    engine: 'opencv-wasm' | 'typed-array-worker' | 'typed-array-main'
  ) => {
    if (engine === 'opencv-wasm') return 'OpenCV.js WASM Worker';
    if (engine === 'typed-array-worker') return 'TypedArray Web Worker';
    return 'TypedArray Main Thread';
  };

  return (
    <div className="space-y-5">
      {/* Global Pipeline Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Modular Processing Pipeline
            </h2>
            <p className="text-sm text-slate-500 mt-0.5 leading-relaxed">
              Executes locally in strict order: Geometric → DCT Frequency → Pixel Noise &amp;
              Dithering → Metadata Cleaning &amp; Final Encoding.
            </p>
          </div>

          <button
            type="button"
            disabled={isCleaning}
            onClick={onRunPipeline}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4" />
            {isCleaning ? 'Running Worker Pipeline...' : 'Run Pipeline & Measure Diagnostics'}
          </button>
        </div>

        {/* Master Switch, Strict Lossless Mode, Text/Logo Guard, Reproducible Seed */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          {/* Master Transform Switch */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Sparkles className="w-4 h-4 text-blue-600" />
                Master Transform Switch
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enables geometric, frequency, and pixel-level stages. Turning this OFF leaves only
                metadata cleaning and container encoding active.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.masterEnabled}
              onChange={toggleMasterSwitch}
              label="Master Transform Switch"
            />
          </div>

          {/* Strict Lossless Mode */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Lock className="w-4 h-4 text-emerald-700" />
                Strict Lossless Mode
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Forces lossless PNG and bypasses all pixel/frequency transforms for bit-exact
                fidelity (PSNR = ∞, SSIM = 1.0000).
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.strictLossless}
              onChange={toggleStrictLossless}
              label="Strict Lossless Mode"
            />
          </div>

          {/* Edge / Logo / Arabic Typography Guard */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-white">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Shield className="w-4 h-4 text-slate-700" />
                Protect Logos &amp; Arabic Text
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Applies Sobel gradient masking so crisp vector edges, brand marks, and Arabic
                letterforms / diacritics remain sharp.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.preserveEdgesAndText}
              disabled={pipeline.strictLossless}
              onChange={(val) => updatePipeline({ preserveEdgesAndText: val })}
              label="Protect Logos and Arabic Text"
            />
          </div>

          {/* Reproducible Seed & Worker Engine */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="pipeline-seed-input"
                className="text-sm font-semibold text-slate-900"
              >
                Reproducible Seed
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="pipeline-seed-input"
                  type="number"
                  min={0}
                  max={4294967295}
                  value={pipeline.seed}
                  onChange={(e) =>
                    updatePipeline({
                      seed: Math.max(0, Math.min(4294967295, parseInt(e.target.value, 10) || 0)),
                    })
                  }
                  className="w-32 px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={randomizeSeed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <Dices className="w-3.5 h-3.5" />
                  Randomize
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-600 cursor-pointer pt-1 border-t border-slate-100">
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-slate-400" />
                Prefer OpenCV.js WASM in Web Worker (automatic TypedArray fallback)
              </span>
              <input
                type="checkbox"
                checked={pipeline.useOpenCvIfAvailable}
                onChange={(e) => updatePipeline({ useOpenCvIfAvailable: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Automatic Compatibility & Redundancy Detection */}
      {issues.length > 0 && (
        <div className="space-y-2.5">
          {issues.map((issue) => {
            const isError = issue.severity === 'error';
            const isWarning = issue.severity === 'warning';
            const containerCls = isError
              ? 'border-red-200 bg-red-50 text-red-950'
              : isWarning
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-slate-200 bg-white text-slate-800';

            return (
              <div
                key={issue.id}
                className={`rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 ${containerCls}`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  {isError || isWarning ? (
                    <AlertTriangle
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isError ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                  ) : (
                    <Info className="w-4 h-4 mt-0.5 shrink-0 text-blue-600" />
                  )}
                  <div className="text-sm space-y-0.5">
                    <p className="font-semibold">{issue.title}</p>
                    <p className="text-xs opacity-90 leading-relaxed">{issue.detail}</p>
                  </div>
                </div>

                {issue.fixLabel && issue.applyFix && (
                  <button
                    type="button"
                    onClick={() => {
                      const resolved = issue.applyFix!(pipeline, options.targetFormat);
                      onChangeOptions({
                        ...options,
                        pipeline: resolved.pipeline,
                        targetFormat: resolved.targetFormat ?? options.targetFormat,
                      });
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {issue.fixLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Ordered Stage Pipeline Cards */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
        {/* Stage 1: Subpixel Geometric Transformations */}
        <div className={`p-5 space-y-3 ${transformsLockedOut ? 'opacity-65' : ''}`}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                <span>STAGE 1</span>
                <span aria-hidden="true">·</span>
                <span>GEOMETRIC LAYER</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                Subpixel Geometric Transformations
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Applies subpixel translation, micro-rotation, and micro-scale via Catmull-Rom
                Bicubic / OpenCV affine warp while preserving exact image dimensions.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.subpixelGeo.enabled}
              disabled={transformsLockedOut}
              onChange={(enabled) =>
                updatePipeline({
                  subpixelGeo: { ...pipeline.subpixelGeo, enabled },
                })
              }
              label="Toggle Subpixel Geometric Transformations"
            />
          </div>

          {pipeline.subpixelGeo.enabled && !transformsLockedOut && (
            <div className="pt-1 flex items-center gap-4">
              <span className="text-xs text-slate-600 w-20 shrink-0">Intensity</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={pipeline.subpixelGeo.intensity}
                onChange={(e) =>
                  updatePipeline({
                    subpixelGeo: {
                      ...pipeline.subpixelGeo,
                      intensity: Number(e.target.value),
                    },
                  })
                }
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 w-12 text-right">
                {pipeline.subpixelGeo.intensity}%
              </span>
            </div>
          )}
        </div>

        {/* Stage 2: DCT Frequency Perturbations */}
        <div className={`p-5 space-y-3 ${transformsLockedOut ? 'opacity-65' : ''}`}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                <span>STAGE 2</span>
                <span aria-hidden="true">·</span>
                <span>FREQUENCY DOMAIN</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                DCT-Based Frequency Perturbations
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Transforms 8×8 luminance blocks into DCT coefficients and applies seeded zero-mean
                perturbations to mid-frequency AC bands, attenuated on text/logo edge blocks.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.dctPerturb.enabled}
              disabled={transformsLockedOut}
              onChange={(enabled) =>
                updatePipeline({
                  dctPerturb: { ...pipeline.dctPerturb, enabled },
                })
              }
              label="Toggle DCT Frequency Perturbations"
            />
          </div>

          {pipeline.dctPerturb.enabled && !transformsLockedOut && (
            <div className="pt-1 flex items-center gap-4">
              <span className="text-xs text-slate-600 w-20 shrink-0">Intensity</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={pipeline.dctPerturb.intensity}
                onChange={(e) =>
                  updatePipeline({
                    dctPerturb: {
                      ...pipeline.dctPerturb,
                      intensity: Number(e.target.value),
                    },
                  })
                }
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 w-12 text-right">
                {pipeline.dctPerturb.intensity}%
              </span>
            </div>
          )}
        </div>

        {/* Stage 3a: Low-Amplitude Noise */}
        <div className={`p-5 space-y-3 ${transformsLockedOut ? 'opacity-65' : ''}`}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                <span>STAGE 3A</span>
                <span aria-hidden="true">·</span>
                <span>PIXEL LAYER</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                Low-Amplitude Seeded Noise
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Injects deterministic luma-coupled micro-noise (sigma up to ~2.1 levels) with
                gradient attenuation to preserve crisp strokes and logos.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.lowAmpNoise.enabled}
              disabled={transformsLockedOut}
              onChange={(enabled) =>
                updatePipeline({
                  lowAmpNoise: { ...pipeline.lowAmpNoise, enabled },
                })
              }
              label="Toggle Low-Amplitude Noise"
            />
          </div>

          {pipeline.lowAmpNoise.enabled && !transformsLockedOut && (
            <div className="pt-1 flex items-center gap-4">
              <span className="text-xs text-slate-600 w-20 shrink-0">Intensity</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={pipeline.lowAmpNoise.intensity}
                onChange={(e) =>
                  updatePipeline({
                    lowAmpNoise: {
                      ...pipeline.lowAmpNoise,
                      intensity: Number(e.target.value),
                    },
                  })
                }
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 w-12 text-right">
                {pipeline.lowAmpNoise.intensity}%
              </span>
            </div>
          )}
        </div>

        {/* Stage 3b: Adaptive Dithering */}
        <div className={`p-5 space-y-3 ${transformsLockedOut ? 'opacity-65' : ''}`}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                <span>STAGE 3B</span>
                <span aria-hidden="true">·</span>
                <span>PIXEL LAYER</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                Adaptive Ordered Dithering
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Applies an edge-aware 4×4 Bayer threshold lattice in smooth tonal gradients while
                skipping high-contrast edges and Arabic text glyphs.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.adaptiveDither.enabled}
              disabled={transformsLockedOut}
              onChange={(enabled) =>
                updatePipeline({
                  adaptiveDither: { ...pipeline.adaptiveDither, enabled },
                })
              }
              label="Toggle Adaptive Dithering"
            />
          </div>

          {pipeline.adaptiveDither.enabled && !transformsLockedOut && (
            <div className="pt-1 flex items-center gap-4">
              <span className="text-xs text-slate-600 w-20 shrink-0">Intensity</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={pipeline.adaptiveDither.intensity}
                onChange={(e) =>
                  updatePipeline({
                    adaptiveDither: {
                      ...pipeline.adaptiveDither,
                      intensity: Number(e.target.value),
                    },
                  })
                }
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 w-12 text-right">
                {pipeline.adaptiveDither.intensity}%
              </span>
            </div>
          )}
        </div>

        {/* Stage 4: Metadata Cleaning & Configurable Final Encoding */}
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                <span>STAGE 4</span>
                <span aria-hidden="true">·</span>
                <span>CONTAINER &amp; ENCODING</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                Metadata Cleaning &amp; Final Image Encoding
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Rebuilds the output container into PNG, JPEG, or WebP and strips EXIF, XMP, IPTC,
                C2PA, and ancillary chunks when enabled.
              </p>
            </div>
            <ToggleSwitch
              checked={pipeline.metadataCleanEnabled}
              onChange={(metadataCleanEnabled) => updatePipeline({ metadataCleanEnabled })}
              label="Toggle Metadata Cleaning"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Final Output Format
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(['png', 'jpeg', 'webp'] as ImageFormat[]).map((fmt) => {
                  const activeFormat = pipeline.strictLossless ? 'png' : options.targetFormat;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      disabled={pipeline.strictLossless && fmt !== 'png'}
                      onClick={() => onChangeOptions({ ...options, targetFormat: fmt })}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md uppercase transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        activeFormat === fmt
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {fmt === 'jpeg' ? 'JPEG' : fmt.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Encoder Quality
              </span>
              {pipeline.strictLossless || options.targetFormat === 'png' ? (
                <div className="px-3 py-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg">
                  Lossless Deflate PNG (exact pixel values)
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="inline-flex p-1 bg-slate-100 rounded-lg shrink-0">
                    <button
                      type="button"
                      onClick={() => onChangeOptions({ ...options, qualityMode: 'auto' })}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        options.qualityMode === 'auto'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeOptions({ ...options, qualityMode: 'custom' })}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        options.qualityMode === 'custom'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {options.qualityMode === 'custom' ? (
                    <div className="flex items-center gap-2 flex-1">
                      <Sliders className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <input
                        type="range"
                        min={0.65}
                        max={1}
                        step={0.01}
                        value={options.quality}
                        onChange={(e) =>
                          onChangeOptions({ ...options, quality: parseFloat(e.target.value) })
                        }
                        className="flex-1 accent-blue-600 cursor-pointer"
                      />
                      <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 w-10 text-right">
                        {Math.round(options.quality * 100)}%
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">Size-matched</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Local Robustness Diagnostics (SSIM, PSNR, pHash, dHash) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Local Robustness &amp; Fidelity Diagnostics
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Measures perceptual hash sensitivity and visual quality locally for evaluation only.
              No guarantee of platform or Facebook detection avoidance is implied or claimed.
            </p>
          </div>
          {diagnostics && (
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {formatEngineLabel(diagnostics.engineUsed)} · {diagnostics.processingTimeMs.toFixed(1)} ms
            </span>
          )}
        </div>

        {!diagnostics ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              No diagnostics computed yet for current settings
            </p>
            <p className="text-xs text-slate-500">
              Click &ldquo;Run Pipeline &amp; Measure Diagnostics&rdquo; to compute SSIM, PSNR,
              64-bit pHash, and 64-bit dHash deltas.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* 4 Key Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <span className="text-xs font-medium text-slate-500 block">SSIM (Luminance)</span>
                <span className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-1 block">
                  {diagnostics.ssim.toFixed(4)}
                </span>
                <span className="text-xs text-slate-500">
                  {diagnostics.ssim >= 0.99
                    ? 'Virtually indistinguishable'
                    : diagnostics.ssim >= 0.95
                    ? 'High structural preservation'
                    : 'Noticeable structural shift'}
                </span>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <span className="text-xs font-medium text-slate-500 block">PSNR</span>
                <span className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-1 block">
                  {diagnostics.psnrDb === null
                    ? '∞ dB'
                    : `${diagnostics.psnrDb.toFixed(2)} dB`}
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  MAE {diagnostics.meanAbsoluteError.toFixed(3)} · Max Δ {diagnostics.maxChannelDiff}
                </span>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <span className="text-xs font-medium text-slate-500 block">
                  pHash Hamming Δ
                </span>
                <span className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-1 block">
                  {diagnostics.pHash.hammingDistance} / 64 bits
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {diagnostics.pHash.similarityPercent.toFixed(1)}% hash match
                </span>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <span className="text-xs font-medium text-slate-500 block">
                  dHash Hamming Δ
                </span>
                <span className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-1 block">
                  {diagnostics.dHash.hammingDistance} / 64 bits
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {diagnostics.dHash.similarityPercent.toFixed(1)}% hash match
                </span>
              </div>
            </div>

            {/* Hash Digests & Executed Stages */}
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
              <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-600">64-bit pHash (DCT)</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {diagnostics.pHash.originalHex} → {diagnostics.pHash.processedHex}
                </span>
              </div>
              <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-600">64-bit dHash (Gradient)</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {diagnostics.dHash.originalHex} → {diagnostics.dHash.processedHex}
                </span>
              </div>
              <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-600">Executed Pipeline Order</span>
                <span className="inline-flex items-center gap-1.5 text-slate-800 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {diagnostics.stagesApplied.join(' → ')}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
