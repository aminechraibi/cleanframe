import React, { useState } from 'react';
import { Sparkles, Sliders, Download, Check, Copy } from 'lucide-react';
import type {
  CleanMode,
  CleanOptions,
  CleanedResult,
  ImageAnalysisResult,
  ImageFormat,
  QualityMode,
  SocialBackdrop,
  SocialFitMode,
} from '@/src/types/metadata';
import { formatBytes } from '@/src/lib/metadata/binaryUtils';
import { SOCIAL_SIZE_PRESETS } from '@/src/lib/image/socialPresets';

interface CleanControlsProps {
  analysis: ImageAnalysisResult;
  options: CleanOptions;
  onChangeOptions: (next: CleanOptions) => void;
  onReconstruct: () => void;
  isCleaning: boolean;
  cleanedResult: CleanedResult | null;
  isConfigStale?: boolean;
  onDownload: () => void;
  onCopyCleaned: () => Promise<void>;
  onOpenPipeline?: () => void;
}

export const CleanControls: React.FC<CleanControlsProps> = ({
  analysis,
  options,
  onChangeOptions,
  onReconstruct,
  isCleaning,
  cleanedResult,
  isConfigStale = false,
  onDownload,
  onCopyCleaned,
  onOpenPipeline,
}) => {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const setMode = (mode: CleanMode) => {
    onChangeOptions({ ...options, mode });
  };

  const setFormat = (targetFormat: ImageFormat) => {
    onChangeOptions({ ...options, targetFormat });
  };

  const setQualityMode = (qualityMode: QualityMode) => {
    onChangeOptions({ ...options, qualityMode });
  };

  const handleCopy = async () => {
    setCopyError(null);
    try {
      await onCopyCleaned();
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : 'Unable to copy image.');
    }
  };

  const effectiveFormat = options.pipeline.strictLossless ? 'png' : options.targetFormat;
  const willFlattenAlpha = analysis.hasAlpha && effectiveFormat === 'jpeg';
  const isResizedPreset = options.sizePresetId !== 'original';

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Reconstruction &amp; Export</h2>
        <p className="text-sm text-slate-500 mt-0.5 leading-relaxed">
          Rebuilds pixels into a fresh buffer and removes hidden metadata payloads.
        </p>
      </div>

      {/* Mode Switch */}
      <div>
        <span className="block text-sm font-medium text-slate-700 mb-2">Removal Mode</span>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('complete')}
            className={`px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              options.mode === 'complete'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Complete Strip
          </button>
          <button
            type="button"
            onClick={() => setMode('selective')}
            className={`px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              options.mode === 'selective'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Selective Keep
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-2 leading-relaxed">
          {options.mode === 'complete'
            ? 'Exports a fresh pixel buffer with zero EXIF, XMP, IPTC, C2PA, or text chunks.'
            : `Keeping ${options.keptEntryIds.length} field${
                options.keptEntryIds.length === 1 ? '' : 's'
              } and ${options.keptChunkIndices.length} chunk${
                options.keptChunkIndices.length === 1 ? '' : 's'
              } selected in the Inspector.`}
        </p>
      </div>

      {/* Export Size Preset */}
      <div className="space-y-2.5">
        <label htmlFor="export-size-select" className="block text-sm font-medium text-slate-700">
          Output Size
        </label>
        <select
          id="export-size-select"
          value={options.sizePresetId}
          onChange={(e) => onChangeOptions({ ...options, sizePresetId: e.target.value })}
          className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white cursor-pointer"
        >
          {SOCIAL_SIZE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === 'original'
                ? `Original Size (${analysis.width} × ${analysis.height})`
                : p.id === 'custom'
                ? `Custom Size (${options.customWidth} × ${options.customHeight})`
                : `${p.platform}: ${p.label} (${p.width} × ${p.height})`}
            </option>
          ))}
        </select>

        {options.sizePresetId === 'custom' && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="number"
              min={16}
              max={8192}
              aria-label="Custom width"
              value={options.customWidth}
              onChange={(e) =>
                onChangeOptions({
                  ...options,
                  customWidth: Math.max(16, parseInt(e.target.value, 10) || 16),
                })
              }
              className="w-full px-3 py-1.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
            />
            <span className="text-slate-400 text-sm">×</span>
            <input
              type="number"
              min={16}
              max={8192}
              aria-label="Custom height"
              value={options.customHeight}
              onChange={(e) =>
                onChangeOptions({
                  ...options,
                  customHeight: Math.max(16, parseInt(e.target.value, 10) || 16),
                })
              }
              className="w-full px-3 py-1.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
            />
          </div>
        )}

        {isResizedPreset && (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'cover', label: 'Fill & Crop' },
                  { id: 'contain', label: 'Fit Image' },
                ] as { id: SocialFitMode; label: string }[]
              ).map((fm) => (
                <button
                  key={fm.id}
                  type="button"
                  onClick={() => onChangeOptions({ ...options, fitMode: fm.id })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    options.fitMode === fm.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {fm.label}
                </button>
              ))}
            </div>

            {options.fitMode === 'contain' && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'blur', label: 'Blur' },
                      { id: 'dominant', label: 'Dominant' },
                      { id: 'custom', label: 'Custom' },
                      { id: 'white', label: 'White' },
                      { id: 'black', label: 'Dark' },
                      { id: 'transparent', label: 'Alpha' },
                    ] as { id: SocialBackdrop; label: string }[]
                  ).map((bg) => {
                    const disabled = bg.id === 'transparent' && options.targetFormat === 'jpeg';
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => onChangeOptions({ ...options, backdrop: bg.id })}
                        className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer disabled:opacity-40 ${
                          options.backdrop === bg.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {bg.id === 'custom' && (
                          <span
                            className="w-2.5 h-2.5 rounded-xs border border-slate-300 shrink-0"
                            style={{ backgroundColor: options.backdropCustomColor }}
                          />
                        )}
                        {bg.label}
                      </button>
                    );
                  })}
                </div>

                {options.backdrop === 'custom' && (
                  <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                    <span className="text-xs text-slate-600 font-medium">Custom Color</span>
                    <div className="inline-flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="Pick custom backdrop color"
                        value={
                          /^#[0-9a-fA-F]{6}$/.test(options.backdropCustomColor)
                            ? options.backdropCustomColor
                            : '#334155'
                        }
                        onChange={(e) =>
                          onChangeOptions({ ...options, backdropCustomColor: e.target.value })
                        }
                        className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0"
                      />
                      <input
                        type="text"
                        aria-label="Custom backdrop hex color"
                        value={options.backdropCustomColor}
                        onChange={(e) =>
                          onChangeOptions({ ...options, backdropCustomColor: e.target.value })
                        }
                        maxLength={7}
                        className="w-20 text-xs font-mono text-slate-800 bg-transparent focus:outline-none uppercase text-right"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Output Format */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-slate-700">Export Format</span>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={options.pipeline.strictLossless}
              onChange={(e) => {
                const strictLossless = e.target.checked;
                onChangeOptions({
                  ...options,
                  targetFormat: strictLossless ? 'png' : options.targetFormat,
                  pipeline: {
                    ...options.pipeline,
                    strictLossless,
                    masterEnabled: strictLossless ? false : options.pipeline.masterEnabled,
                  },
                });
              }}
              className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
            />
            <span>Strict Lossless</span>
          </label>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
          {(['png', 'jpeg', 'webp'] as ImageFormat[]).map((fmt) => {
            const activeFormat = options.pipeline.strictLossless ? 'png' : options.targetFormat;
            return (
              <button
                key={fmt}
                type="button"
                disabled={options.pipeline.strictLossless && fmt !== 'png'}
                onClick={() => setFormat(fmt)}
                className={`px-3 py-2 text-sm font-medium rounded-md transition-colors uppercase whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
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
        {analysis.format !== 'png' &&
          (options.targetFormat === 'png' || options.pipeline.strictLossless) && (
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">
              Exporting a lossy {analysis.format.toUpperCase()} as lossless PNG preserves every
              decoded pixel, which increases file size compared to {analysis.format.toUpperCase()}.
            </p>
          )}
      </div>

      {/* Pipeline Status Summary */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
        <div className="text-slate-600">
          {options.pipeline.strictLossless ? (
            <span className="font-medium text-emerald-700">
              Strict Lossless · Transforms bypassed
            </span>
          ) : options.pipeline.masterEnabled ? (
            <span className="font-medium text-blue-700">
              Pipeline active (Seed {options.pipeline.seed})
            </span>
          ) : (
            <span>Transforms OFF · Buffer clean only</span>
          )}
        </div>
        {onOpenPipeline && (
          <button
            type="button"
            onClick={onOpenPipeline}
            className="font-medium text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
          >
            Configure
          </button>
        )}
      </div>

      {/* Quality Optimization for JPEG / WebP */}
      {!options.pipeline.strictLossless && options.targetFormat !== 'png' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-slate-400" />
              Compression Quality
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setQualityMode('auto')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                options.qualityMode === 'auto'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Auto Size-Match
            </button>
            <button
              type="button"
              onClick={() => setQualityMode('custom')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                options.qualityMode === 'custom'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Custom Slider
            </button>
          </div>

          {options.qualityMode === 'auto' ? (
            <p className="text-xs text-slate-500 leading-relaxed">
              Automatically selects the highest quality (up to 92%) that keeps the cleaned file
              smaller than or equal to the original pixel payload.
            </p>
          ) : (
            <div className="pt-1">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-600">Manual quality target</span>
                <span className="font-mono tabular-nums text-slate-900 font-semibold">
                  {Math.round(options.quality * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.65}
                max={1}
                step={0.01}
                value={options.quality}
                onChange={(e) =>
                  onChangeOptions({ ...options, quality: parseFloat(e.target.value) })
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>
          )}
        </div>
      )}

      {/* Alpha Transparency Warning when JPEG selected */}
      {willFlattenAlpha && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5">
          <p className="text-xs text-amber-900 leading-relaxed">
            This image has alpha transparency. JPEG does not support transparency; transparent
            pixels will be composited onto the chosen backdrop. Use PNG or WebP to preserve alpha.
          </p>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-amber-900 font-medium">Backdrop:</span>
            <button
              type="button"
              onClick={() => onChangeOptions({ ...options, flattenBgColor: '#ffffff' })}
              className={`px-3 py-1.5 rounded-md border text-xs cursor-pointer ${
                options.flattenBgColor === '#ffffff'
                  ? 'border-slate-900 bg-white text-slate-900 font-medium'
                  : 'border-amber-300 bg-white/70 text-slate-600'
              }`}
            >
              White
            </button>
            <button
              type="button"
              onClick={() => onChangeOptions({ ...options, flattenBgColor: '#000000' })}
              className={`px-3 py-1.5 rounded-md border text-xs cursor-pointer ${
                options.flattenBgColor === '#000000'
                  ? 'border-slate-900 bg-slate-900 text-white font-medium'
                  : 'border-amber-300 bg-white/70 text-slate-600'
              }`}
            >
              Black
            </button>
          </div>
        </div>
      )}

      {/* Primary Reconstruction, Copy & Download Actions */}
      <div className="pt-1 space-y-2.5">
        <button
          type="button"
          disabled={isCleaning}
          onClick={onReconstruct}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" />
          {isCleaning
            ? 'Reconstructing Pixel Buffer...'
            : cleanedResult
            ? 'Re-run Pixel Reconstruction'
            : 'Reconstruct & Clean Image'}
        </button>

        {cleanedResult && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isCleaning}
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  {isConfigStale ? 'Apply & Copy' : 'Copy Clean'}
                </>
              )}
            </button>
            <button
              type="button"
              disabled={isCleaning}
              onClick={onDownload}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {isCleaning
                ? 'Applying...'
                : isConfigStale
                ? 'Apply & Export'
                : `Export (${formatBytes(cleanedResult.fileSize)})`}
            </button>
          </div>
        )}

        {isConfigStale && !isCleaning && (
          <p className="text-xs text-amber-700">
            Settings updated since last build — Export will automatically apply your latest config.
          </p>
        )}

        {copyError && (
          <p className="text-xs text-red-700">{copyError}</p>
        )}
      </div>

      {cleanedResult && (
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-sm text-slate-600">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <Check className="w-4 h-4" />
            {cleanedResult.remainingMetadataCount === 0
              ? '0 metadata remaining'
              : `${cleanedResult.remainingMetadataCount} kept item(s)`}
          </span>
          <span className="font-mono tabular-nums text-slate-700 font-medium">
            {cleanedResult.sizeDeltaBytes <= 0
              ? formatBytes(cleanedResult.sizeDeltaBytes)
              : `+${formatBytes(cleanedResult.sizeDeltaBytes)}`}
          </span>
        </div>
      )}
    </section>
  );
};
