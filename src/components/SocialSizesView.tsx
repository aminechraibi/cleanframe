import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check, Download, Maximize2 } from 'lucide-react';
import type {
  CleanOptions,
  ImageAnalysisResult,
  SocialBackdrop,
  SocialFitMode,
  SocialSizePreset,
} from '@/src/types/metadata';
import {
  SOCIAL_SIZE_PRESETS,
  copyCanvasAsCleanPng,
  extractDominantColor,
  renderImageToTargetCanvas,
} from '@/src/lib/image/socialPresets';
import { reconstructAndCleanImage } from '@/src/lib/image/reconstructor';
import { processPixelsInWorker } from '@/src/lib/pipeline/workerClient';
import { formatBytes } from '@/src/lib/metadata/binaryUtils';

interface SocialSizesViewProps {
  analysis: ImageAnalysisResult;
  options: CleanOptions;
  onChangeOptions: (next: CleanOptions) => void;
  onExportPreset?: (presetId: string) => void;
}

const SocialPresetPreview: React.FC<{
  sourceCanvas: HTMLCanvasElement | null;
  width: number;
  height: number;
  fitMode: SocialFitMode;
  backdrop: SocialBackdrop;
  customColor: string;
}> = ({ sourceCanvas, width, height, fitMode, backdrop, customColor }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const dest = canvasRef.current;
    if (!dest || !sourceCanvas) return;

    // Render crisp scaled preview (max 320px on longest side for fast UI previews)
    const maxPreview = 320;
    const scale = Math.min(1, maxPreview / Math.max(width, height));
    const pw = Math.max(16, Math.round(width * scale));
    const ph = Math.max(16, Math.round(height * scale));

    const rendered = renderImageToTargetCanvas(
      sourceCanvas,
      pw,
      ph,
      fitMode,
      backdrop,
      customColor
    );
    dest.width = pw;
    dest.height = ph;
    const ctx = dest.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(rendered, 0, 0);
    }
  }, [sourceCanvas, width, height, fitMode, backdrop, customColor]);

  return (
    <div className="h-44 checkerboard-bg flex items-center justify-center p-3 overflow-hidden border-b border-slate-200">
      <canvas
        ref={canvasRef}
        className="max-h-full max-w-full object-contain rounded shadow-xs border border-slate-200/80"
      />
    </div>
  );
};

export const SocialSizesView: React.FC<SocialSizesViewProps> = ({
  analysis,
  options,
  onChangeOptions,
}) => {
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [dominantColor, setDominantColor] = useState<string>('#334155');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastExportInfo, setLastExportInfo] = useState<{
    id: string;
    fileName: string;
    fileSize: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        setSourceCanvas(c);
        setDominantColor(extractDominantColor(c));
      }
    };
    img.src = analysis.previewUrl;
    return () => {
      cancelled = true;
    };
  }, [analysis.previewUrl]);

  const getTargetDims = (preset: SocialSizePreset) => {
    if (preset.id === 'original') {
      return { w: analysis.width, h: analysis.height };
    }
    if (preset.id === 'custom') {
      return {
        w: Math.max(16, Math.min(8192, Math.round(options.customWidth || analysis.width))),
        h: Math.max(16, Math.min(8192, Math.round(options.customHeight || analysis.height))),
      };
    }
    return { w: preset.width, h: preset.height };
  };

  const handleCopySize = async (preset: SocialSizePreset) => {
    if (!sourceCanvas) return;
    setActionError(null);
    setBusyId(`copy-${preset.id}`);
    try {
      const { w, h } = getTargetDims(preset);
      const effectiveFormat = options.pipeline.strictLossless ? 'png' : options.targetFormat;
      const effectiveBackdrop =
        effectiveFormat === 'jpeg' && options.backdrop === 'transparent'
          ? 'white'
          : options.backdrop;
      const rendered = renderImageToTargetCanvas(
        sourceCanvas,
        w,
        h,
        preset.id === 'original' ? 'cover' : options.fitMode,
        effectiveBackdrop,
        options.backdropCustomColor
      );

      if (!options.pipeline.strictLossless && options.pipeline.masterEnabled) {
        const rCtx = rendered.getContext('2d', { willReadFrequently: true });
        if (rCtx) {
          const imgData = rCtx.getImageData(0, 0, w, h);
          const workerOut = await processPixelsInWorker({
            rgbaBytes: imgData.data,
            width: w,
            height: h,
            config: options.pipeline,
          });
          const outImg = rCtx.createImageData(w, h);
          outImg.data.set(workerOut.rgbaBytes);
          rCtx.putImageData(outImg, 0, 0);
        }
      }

      await copyCanvasAsCleanPng(rendered);
      setCopiedId(preset.id);
      setTimeout(() => setCopiedId((prev) => (prev === preset.id ? null : prev)), 2000);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to copy image to clipboard.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleExportSize = async (preset: SocialSizePreset) => {
    setActionError(null);
    setBusyId(`export-${preset.id}`);
    try {
      const res = await reconstructAndCleanImage(analysis, {
        ...options,
        sizePresetId: preset.id,
      });
      const a = document.createElement('a');
      a.href = res.objectUrl;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setLastExportInfo({
        id: preset.id,
        fileName: res.fileName,
        fileSize: res.fileSize,
      });
      setTimeout(() => URL.revokeObjectURL(res.objectUrl), 1500);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to export social size.');
    } finally {
      setBusyId(null);
    }
  };

  const effectiveFormat = options.pipeline.strictLossless ? 'png' : options.targetFormat;
  const effectiveBackdrop =
    effectiveFormat === 'jpeg' && options.backdrop === 'transparent'
      ? 'white'
      : options.backdrop;

  return (
    <div className="space-y-5">
      {/* Framing & Backdrop Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Clean Social &amp; Custom Export Sizes
            </h3>
            <p className="text-sm text-slate-500 mt-0.5">
              Every copy or export is rebuilt pixel-by-pixel with metadata stripped according to
              your current removal mode ({options.mode === 'complete' ? 'Complete Strip' : 'Selective Keep'})
              {options.pipeline.strictLossless
                ? ' · Strict Lossless PNG'
                : options.pipeline.masterEnabled
                ? ` · Pipeline Active (Seed ${options.pipeline.seed})`
                : ''}.
            </p>
          </div>

          <span className="text-xs font-mono text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg">
            Format: {effectiveFormat.toUpperCase()}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-slate-100">
          {/* Fit Mode */}
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-medium text-slate-700">Framing:</span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => onChangeOptions({ ...options, fitMode: 'cover' })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  options.fitMode === 'cover'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fill &amp; Crop
              </button>
              <button
                type="button"
                onClick={() => onChangeOptions({ ...options, fitMode: 'contain' })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  options.fitMode === 'contain'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fit Entire Image
              </button>
            </div>
          </div>

          {/* Backdrop when Contain is selected */}
          {options.fitMode === 'contain' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-medium text-slate-700">Backdrop:</span>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'blur', label: 'Blur' },
                    { id: 'dominant', label: 'Dominant' },
                    { id: 'custom', label: 'Custom' },
                    { id: 'white', label: 'White' },
                    { id: 'black', label: 'Dark' },
                    { id: 'transparent', label: 'Transparent' },
                  ] as { id: SocialBackdrop; label: string }[]
                ).map((bg) => {
                  const disabled = bg.id === 'transparent' && effectiveFormat === 'jpeg';
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => onChangeOptions({ ...options, backdrop: bg.id })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        effectiveBackdrop === bg.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {bg.id === 'dominant' && (
                        <span
                          className="w-3 h-3 rounded-xs border border-slate-300 shrink-0"
                          style={{ backgroundColor: dominantColor }}
                        />
                      )}
                      {bg.id === 'custom' && (
                        <span
                          className="w-3 h-3 rounded-xs border border-slate-300 shrink-0"
                          style={{ backgroundColor: options.backdropCustomColor }}
                        />
                      )}
                      {bg.label}
                    </button>
                  );
                })}
              </div>

              {effectiveBackdrop === 'dominant' && (
                <span className="text-xs font-mono text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-md">
                  {dominantColor.toUpperCase()}
                </span>
              )}

              {effectiveBackdrop === 'custom' && (
                <div className="inline-flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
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
                    className="w-20 text-xs font-mono text-slate-800 bg-transparent focus:outline-none uppercase"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Custom Dimension Inputs */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-sm">
          <span className="font-medium text-slate-700 flex items-center gap-1.5">
            <Maximize2 className="w-4 h-4 text-slate-400" />
            Custom Size:
          </span>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            W
            <input
              type="number"
              min={16}
              max={8192}
              value={options.customWidth}
              onChange={(e) =>
                onChangeOptions({
                  ...options,
                  customWidth: Math.max(16, parseInt(e.target.value, 10) || 16),
                })
              }
              className="w-24 px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
          <span className="text-slate-400">×</span>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            H
            <input
              type="number"
              min={16}
              max={8192}
              value={options.customHeight}
              onChange={(e) =>
                onChangeOptions({
                  ...options,
                  customHeight: Math.max(16, parseInt(e.target.value, 10) || 16),
                })
              }
              className="w-24 px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
          <span className="text-xs text-slate-500">px (applied to the Custom Size card below)</span>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}

      {lastExportInfo && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Exported metadata-clean <span className="font-mono font-medium">{lastExportInfo.fileName}</span> ({formatBytes(lastExportInfo.fileSize)}).
        </div>
      )}

      {/* Preset Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {SOCIAL_SIZE_PRESETS.map((preset) => {
          const { w, h } = getTargetDims(preset);
          const isCopying = busyId === `copy-${preset.id}`;
          const isExporting = busyId === `export-${preset.id}`;
          const isCopied = copiedId === preset.id;

          return (
            <div
              key={preset.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
            >
              <SocialPresetPreview
                sourceCanvas={sourceCanvas}
                width={w}
                height={h}
                fitMode={preset.id === 'original' ? 'cover' : options.fitMode}
                backdrop={effectiveBackdrop}
                customColor={options.backdropCustomColor}
              />

              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      {preset.platform}
                    </span>
                    <span className="text-xs font-mono text-slate-500">{preset.ratio}</span>
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{preset.label}</h4>
                  <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                    {w} × {h} px
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(busyId) || !sourceCanvas}
                    onClick={() => handleCopySize(preset)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        {isCopying ? 'Copying...' : 'Copy'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => handleExportSize(preset)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {isExporting ? 'Exporting...' : `Export ${effectiveFormat.toUpperCase()}`}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
