import React, { useState } from 'react';
import { Columns, Eye, Layers, Sparkles } from 'lucide-react';
import type { CleanedResult, ImageAnalysisResult } from '@/src/types/metadata';
import { formatBytes } from '@/src/lib/metadata/binaryUtils';

interface ComparisonViewProps {
  analysis: ImageAnalysisResult;
  cleanedResult: CleanedResult | null;
  onReconstruct: () => void;
  isCleaning: boolean;
}

type CompareMode = 'split' | 'side' | 'diff';

export const ComparisonView: React.FC<ComparisonViewProps> = ({
  analysis,
  cleanedResult,
  onReconstruct,
  isCleaning,
}) => {
  const [compareMode, setCompareMode] = useState<CompareMode>('split');
  const [splitPos, setSplitPos] = useState(50);
  const [amplifyDiff, setAmplifyDiff] = useState(true);

  if (!cleanedResult) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
        <p className="text-base font-semibold text-slate-900">
          Run Pixel Reconstruction to Compare Original &amp; Cleaned Output
        </p>
        <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
          Reconstructing the image into a fresh pixel buffer computes file size deltas, metadata
          differences, PSNR fidelity, and pixel-by-pixel heatmaps.
        </p>
        <button
          type="button"
          disabled={isCleaning}
          onClick={onReconstruct}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" />
          {isCleaning ? 'Reconstructing...' : 'Reconstruct & Compare'}
        </button>
      </div>
    );
  }

  const { pixelDiff } = cleanedResult;
  const isExactBitMatch = pixelDiff.changedPixels === 0;
  const sizeIncreased = cleanedResult.sizeDeltaBytes > 0;

  return (
    <div className="space-y-5">
      {/* Summary Comparison Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 bg-white border border-slate-200 rounded-xl p-5">
        <div>
          <p className="text-xs font-medium text-slate-500">File Size</p>
          <p className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {formatBytes(analysis.fileSize)} → {formatBytes(cleanedResult.fileSize)}
          </p>
          <p
            className={`text-xs font-mono tabular-nums mt-1 ${
              sizeIncreased ? 'text-amber-700 font-medium' : 'text-emerald-700 font-medium'
            }`}
          >
            {cleanedResult.sizeDeltaBytes <= 0
              ? `${formatBytes(cleanedResult.sizeDeltaBytes)} (${cleanedResult.sizeDeltaPercent.toFixed(1)}%)`
              : `+${formatBytes(cleanedResult.sizeDeltaBytes)} (+${cleanedResult.sizeDeltaPercent.toFixed(1)}%)`}
            {cleanedResult.encodedQuality
              ? ` · Q${Math.round(cleanedResult.encodedQuality * 100)}`
              : ''}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500">Metadata Records</p>
          <p className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {analysis.entries.length} → {cleanedResult.remainingMetadataCount}
          </p>
          <p className="text-xs text-emerald-700 font-medium mt-1">
            {cleanedResult.removedCount} removed · {cleanedResult.keptCount} kept
          </p>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500">Pixel Fidelity</p>
          <p className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {pixelDiff.identicalPercent.toFixed(2)}% Identical
          </p>
          <p className="text-xs font-mono text-slate-500 tabular-nums mt-1">
            {isExactBitMatch
              ? 'Bit-exact RGBA copy'
              : `MAE: ${pixelDiff.meanAbsoluteError.toFixed(3)} · Max Δ: ${pixelDiff.maxChannelDiff}`}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500">PSNR &amp; Geometry</p>
          <p className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {pixelDiff.psnrDb === null ? '∞ dB (Lossless)' : `${pixelDiff.psnrDb.toFixed(2)} dB`}
          </p>
          <p className="text-xs font-mono text-slate-500 tabular-nums mt-1">
            {cleanedResult.resizedFrom
              ? `${cleanedResult.resizedFrom.width}×${cleanedResult.resizedFrom.height} → ${cleanedResult.width}×${cleanedResult.height} px`
              : `${cleanedResult.width} × ${cleanedResult.height} px`}
            {cleanedResult.sizePresetLabel ? ` · ${cleanedResult.sizePresetLabel}` : ''}
            {cleanedResult.orientationBaked ? ' · Upright baked' : ''}
          </p>
        </div>
      </div>

      {/* Local Robustness Metrics (SSIM, pHash, dHash) */}
      {cleanedResult.diagnostics && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Local Robustness Metrics (SSIM &amp; Perceptual Hashes)
            </h3>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {cleanedResult.diagnostics.stagesApplied.join(' → ')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 border-t border-slate-100 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">SSIM Structural Similarity</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {cleanedResult.diagnostics.ssim.toFixed(4)}
              </span>
            </div>

            <div>
              <span className="text-xs text-slate-500 block">pHash Hamming Distance</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {cleanedResult.diagnostics.pHash.hammingDistance} / 64 bits (
                {cleanedResult.diagnostics.pHash.similarityPercent.toFixed(1)}% match)
              </span>
              <span className="block text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                {cleanedResult.diagnostics.pHash.originalHex} →{' '}
                {cleanedResult.diagnostics.pHash.processedHex}
              </span>
            </div>

            <div>
              <span className="text-xs text-slate-500 block">dHash Hamming Distance</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {cleanedResult.diagnostics.dHash.hammingDistance} / 64 bits (
                {cleanedResult.diagnostics.dHash.similarityPercent.toFixed(1)}% match)
              </span>
              <span className="block text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                {cleanedResult.diagnostics.dHash.originalHex} →{' '}
                {cleanedResult.diagnostics.dHash.processedHex}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Diagnostics measure local image quality and perceptual hash sensitivity only, with no
            guarantee of platform or Facebook detection avoidance.
          </p>
        </div>
      )}

      {/* Explain size increase if user switched lossy -> lossless, resized larger, or chose high custom quality */}
      {sizeIncreased && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-700">
          {cleanedResult.resizedFrom
            ? `File size reflects resizing to ${cleanedResult.width} × ${cleanedResult.height} px (${cleanedResult.sizePresetLabel ?? 'target dimensions'}).`
            : analysis.format !== cleanedResult.format && cleanedResult.format === 'png'
            ? `Size increased because the original ${analysis.format.toUpperCase()} used lossy compression, while lossless PNG stores every decoded pixel without discarding data.`
            : 'Size increased because the chosen custom quality setting encodes with less compression than the original file. Switch to Auto Size-Match to keep the output compact.'}
        </div>
      )}

      {/* Visual Comparison Surface */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setCompareMode('split')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                compareMode === 'split'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns className="w-4 h-4" />
              Split Wipe
            </button>
            <button
              type="button"
              onClick={() => setCompareMode('side')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                compareMode === 'side'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-4 h-4" />
              Side-by-Side
            </button>
            <button
              type="button"
              onClick={() => setCompareMode('diff')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                compareMode === 'diff'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-4 h-4" />
              Pixel Diff Map
            </button>
          </div>

          {compareMode === 'split' && (
            <div className="flex items-center gap-3 text-sm text-slate-700">
              <span>Wipe:</span>
              <input
                type="range"
                min={0}
                max={100}
                value={splitPos}
                onChange={(e) => setSplitPos(Number(e.target.value))}
                className="w-36 accent-blue-600 cursor-pointer"
              />
              <span className="font-mono tabular-nums w-10 text-right font-medium">
                {splitPos}%
              </span>
            </div>
          )}

          {compareMode === 'diff' && (
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={amplifyDiff}
                onChange={(e) => setAmplifyDiff(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
              />
              <span>16× Amplified Forensic Diff</span>
            </label>
          )}
        </div>

        <div className="p-5 bg-slate-50">
          {compareMode === 'split' && (
            <div className="relative mx-auto max-w-2xl overflow-hidden rounded-xl border border-slate-200 checkerboard-bg select-none">
              <img
                src={cleanedResult.objectUrl}
                alt="Cleaned reconstructed image"
                className="block w-full h-auto max-h-[480px] object-contain"
              />
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
              >
                <img
                  src={analysis.previewUrl}
                  alt="Original image"
                  className="block w-full h-full max-h-[480px] object-contain"
                />
              </div>
              {/* Split Handle */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-blue-600 pointer-events-none"
                style={{ left: `${splitPos}%` }}
              />
              <div className="flex items-center justify-between px-4 py-2.5 bg-white/95 border-t border-slate-200 text-xs font-medium text-slate-700">
                <span>Left: Original ({formatBytes(analysis.fileSize)})</span>
                <span>Right: Cleaned ({formatBytes(cleanedResult.fileSize)})</span>
              </div>
            </div>
          )}

          {compareMode === 'side' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="checkerboard-bg flex items-center justify-center p-3">
                  <img
                    src={analysis.previewUrl}
                    alt="Original image"
                    className="max-h-80 w-auto object-contain"
                  />
                </div>
                <div className="px-4 py-2.5 border-t border-slate-200 text-sm flex justify-between text-slate-700">
                  <span className="font-medium">Original ({analysis.format.toUpperCase()})</span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(analysis.fileSize)} · {analysis.entries.length} tags
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="checkerboard-bg flex items-center justify-center p-3">
                  <img
                    src={cleanedResult.objectUrl}
                    alt="Cleaned reconstructed image"
                    className="max-h-80 w-auto object-contain"
                  />
                </div>
                <div className="px-4 py-2.5 border-t border-slate-200 text-sm flex justify-between text-slate-700">
                  <span className="font-medium">Cleaned ({cleanedResult.format.toUpperCase()})</span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(cleanedResult.fileSize)} · {cleanedResult.remainingMetadataCount} tags
                  </span>
                </div>
              </div>
            </div>
          )}

          {compareMode === 'diff' && (
            <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 overflow-hidden bg-slate-900">
              <img
                src={amplifyDiff ? pixelDiff.amplifiedDiffUrl : pixelDiff.diffHeatmapUrl}
                alt="Pixel-by-pixel difference visualization"
                className="block w-full h-auto max-h-[480px] object-contain mx-auto"
              />
              <div className="px-4 py-2.5 bg-white border-t border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2 text-slate-600">
                <span>
                  {isExactBitMatch
                    ? 'Zero pixel differences detected across all RGBA channels.'
                    : `${pixelDiff.changedPixels.toLocaleString()} of ${pixelDiff.totalPixels.toLocaleString()} pixels differ due to lossy re-encoding or alpha flattening.`}
                </span>
                <span className="font-mono tabular-nums text-slate-900 font-medium">
                  Max Channel Δ: {pixelDiff.maxChannelDiff} / 255
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Metadata Diff Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Metadata Diff (Original vs. Cleaned)
          </h3>
        </div>
        {analysis.entries.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            Original image had 0 metadata entries; cleaned output also has 0 metadata entries.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-4">Field</th>
                  <th className="py-3 px-4">Original Value</th>
                  <th className="py-3 px-4">Cleaned Output Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analysis.entries.map((e) => {
                  const stillPresent = cleanedResult.verificationAnalysis.entries.some(
                    (ve) => ve.key === e.key && ve.value === e.value
                  );
                  return (
                    <tr key={e.id}>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {e.key}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 max-w-md truncate">
                        {e.value}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium">
                        {stillPresent ? (
                          <span className="text-amber-700">Retained (Selective Keep)</span>
                        ) : (
                          <span className="text-emerald-700">Removed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
