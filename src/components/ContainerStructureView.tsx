import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { CleanMode, ImageAnalysisResult } from '@/src/types/metadata';
import { formatBytes } from '@/src/lib/metadata/binaryUtils';

interface ContainerStructureViewProps {
  analysis: ImageAnalysisResult;
  mode: CleanMode;
  keptChunkIndices: number[];
  onToggleKeepChunk: (index: number) => void;
}

export const ContainerStructureView: React.FC<ContainerStructureViewProps> = ({
  analysis,
  mode,
  keptChunkIndices,
  onToggleKeepChunk,
}) => {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const keptChunkSet = new Set(keptChunkIndices);

  if (analysis.format === 'png') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              PNG Binary Chunk Stream ({analysis.pngChunks.length} chunks)
            </h3>
            <p className="text-sm text-slate-500 mt-0.5">
              Critical chunks (IHDR, PLTE, IDAT, IEND) are preserved; ancillary chunks carry
              metadata.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                {mode === 'selective' && <th className="py-3 pl-4 pr-2">Keep</th>}
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Offset</th>
                <th className="py-3 px-4 text-right">Size</th>
                <th className="py-3 px-4">CRC-32</th>
                <th className="py-3 px-4">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {analysis.pngChunks.map((ch) => {
                const isAncillary =
                  ch.type !== 'IHDR' &&
                  ch.type !== 'PLTE' &&
                  ch.type !== 'tRNS' &&
                  ch.type !== 'IDAT' &&
                  ch.type !== 'IEND';
                const hasText = Boolean(ch.decodedText);
                const isExpanded = expandedIdx === ch.index;
                return (
                  <React.Fragment key={ch.index}>
                    <tr className="hover:bg-slate-50/70">
                      {mode === 'selective' && (
                        <td className="py-3 pl-4 pr-2">
                          {isAncillary ? (
                            <input
                              type="checkbox"
                              checked={keptChunkSet.has(ch.index)}
                              onChange={() => onToggleKeepChunk(ch.index)}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                          ) : (
                            <span className="text-xs text-slate-400">Required</span>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                        {hasText ? (
                          <button
                            type="button"
                            onClick={() => setExpandedIdx(isExpanded ? null : ch.index)}
                            className="inline-flex items-center gap-1.5 hover:text-blue-600 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                            {ch.type}
                          </button>
                        ) : (
                          ch.type
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                        {ch.offset}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 text-right">
                        {formatBytes(ch.length)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 text-xs">
                        {ch.crcHex}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {ch.keyword ? `${ch.description} — "${ch.keyword}"` : ch.description}
                      </td>
                    </tr>
                    {isExpanded && ch.decodedText && (
                      <tr className="bg-slate-50">
                        <td colSpan={mode === 'selective' ? 6 : 5} className="px-4 py-3.5">
                          <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap break-words max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg p-3.5">
                            {ch.decodedText}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (analysis.format === 'jpeg') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            JPEG Marker Segments ({analysis.jpegSegments.length} segments)
          </h3>
          <p className="text-sm text-slate-500 mt-0.5">
            APP1–APP14 and COM segments store EXIF, XMP, ICC, C2PA, and IPTC payloads prior to SOS
            scan data.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Marker</th>
                <th className="py-3 px-4">Hex</th>
                <th className="py-3 px-4">Offset</th>
                <th className="py-3 px-4 text-right">Length</th>
                <th className="py-3 px-4">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {analysis.jpegSegments.map((seg) => (
                <tr key={seg.index} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                    {seg.markerName}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 text-xs">
                    {seg.markerHex}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                    {seg.offset}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-700 text-right">
                    {formatBytes(seg.length)}
                  </td>
                  <td className="py-3 px-4 text-slate-600">{seg.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="p-5 border-b border-slate-200">
        <h3 className="text-base font-semibold text-slate-900">
          WebP RIFF Chunks ({analysis.webpChunks.length} chunks)
        </h3>
        <p className="text-sm text-slate-500 mt-0.5">
          RIFF container layout showing VP8/VP8L bitstream alongside ICCP, EXIF, XMP, and C2PA
          chunks.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-3 px-4">FourCC</th>
              <th className="py-3 px-4">Offset</th>
              <th className="py-3 px-4 text-right">Payload Size</th>
              <th className="py-3 px-4">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {analysis.webpChunks.map((ch) => (
              <tr key={ch.index} className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                  {ch.fourCC}
                </td>
                <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                  {ch.offset}
                </td>
                <td className="py-3 px-4 font-mono tabular-nums text-slate-700 text-right">
                  {formatBytes(ch.length)}
                </td>
                <td className="py-3 px-4 text-slate-600">{ch.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
