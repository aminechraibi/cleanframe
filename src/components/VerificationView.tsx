import React from 'react';
import { ShieldCheck, AlertTriangle, Download, RotateCw, Sparkles } from 'lucide-react';
import type { CleanedResult } from '@/src/types/metadata';
import { formatBytes } from '@/src/lib/metadata/binaryUtils';

interface VerificationViewProps {
  cleanedResult: CleanedResult | null;
  onReconstruct: () => void;
  isCleaning: boolean;
  onDownload: () => void;
  onInspectExported: () => void;
}

export const VerificationView: React.FC<VerificationViewProps> = ({
  cleanedResult,
  onReconstruct,
  isCleaning,
  onDownload,
  onInspectExported,
}) => {
  if (!cleanedResult) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
        <p className="text-base font-semibold text-slate-900">
          No Exported Buffer to Verify Yet
        </p>
        <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
          Reconstruct the image first to run a full binary audit on the exported PNG, JPEG, or WebP
          bytes before downloading.
        </p>
        <button
          type="button"
          disabled={isCleaning}
          onClick={onReconstruct}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" />
          {isCleaning ? 'Reconstructing...' : 'Reconstruct & Verify Export'}
        </button>
      </div>
    );
  }

  const v = cleanedResult.verificationAnalysis;

  return (
    <div className="space-y-5">
      {/* Verification Status Banner */}
      <div
        className={`rounded-xl border p-5 flex flex-wrap items-start justify-between gap-4 ${
          cleanedResult.remainingMetadataCount === 0
            ? 'bg-emerald-50 border-emerald-200'
            : 'bg-amber-50 border-amber-200'
        }`}
      >
        <div className="flex items-start gap-3">
          {cleanedResult.remainingMetadataCount === 0 ? (
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          )}
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {cleanedResult.remainingMetadataCount === 0
                ? 'Verification Passed: Zero Remaining Metadata'
                : `Selective Verification: ${cleanedResult.remainingMetadataCount} Kept Item(s) Present`}
            </h3>
            <p className="text-sm text-slate-700 mt-1 leading-relaxed">
              The exported <span className="font-mono">{cleanedResult.fileName}</span> (
              {formatBytes(cleanedResult.fileSize)}) was re-parsed byte-for-byte after pixel
              reconstruction. GPS coordinates, C2PA manifests, AI parameters, XMP, and IPTC
              records were audited.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Verified File
          </button>
          <button
            type="button"
            onClick={onInspectExported}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
            Load Export into Inspector
          </button>
        </div>
      </div>

      {/* Verification Audit Checklist */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h4 className="text-base font-semibold text-slate-900 mb-4">
          Exported Binary Audit Breakdown
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-100 text-sm">
          <div>
            <p className="text-xs text-slate-500">EXIF / GPS</p>
            <p className="font-mono font-semibold text-slate-900 mt-1">
              {v.entries.filter((e) => e.category === 'exif' || e.category === 'gps').length}{' '}
              remaining
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">XMP / IPTC</p>
            <p className="font-mono font-semibold text-slate-900 mt-1">
              {v.entries.filter((e) => e.category === 'xmp' || e.category === 'iptc').length}{' '}
              remaining
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">C2PA / AI Params</p>
            <p className="font-mono font-semibold text-slate-900 mt-1">
              {v.entries.filter((e) => e.category === 'c2pa' || e.category === 'ai_params').length}{' '}
              remaining
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Software / Text / ICC</p>
            <p className="font-mono font-semibold text-slate-900 mt-1">
              {
                v.entries.filter(
                  (e) =>
                    e.category === 'software' ||
                    e.category === 'png_chunk' ||
                    e.category === 'icc' ||
                    e.category === 'comment'
                ).length
              }{' '}
              remaining
            </p>
          </div>
        </div>

        {/* Exported Container Chunks */}
        <div className="pt-5">
          <p className="text-sm font-medium text-slate-700 mb-3">
            Verified Binary Blocks in Exported {v.format.toUpperCase()} File
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Block</th>
                  <th className="py-2.5 px-4">Offset</th>
                  <th className="py-2.5 px-4 text-right">Size</th>
                  <th className="py-2.5 px-4">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {v.format === 'png' &&
                  v.pngChunks.map((c) => (
                    <tr key={c.index}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                        {c.type}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                        {c.offset}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 text-right">
                        {formatBytes(c.length)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{c.description}</td>
                    </tr>
                  ))}
                {v.format === 'jpeg' &&
                  v.jpegSegments.map((s) => (
                    <tr key={s.index}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                        {s.markerName}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                        {s.offset}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 text-right">
                        {formatBytes(s.length)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{s.description}</td>
                    </tr>
                  ))}
                {v.format === 'webp' &&
                  v.webpChunks.map((c) => (
                    <tr key={c.index}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                        {c.fourCC}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                        {c.offset}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 text-right">
                        {formatBytes(c.length)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{c.description}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
