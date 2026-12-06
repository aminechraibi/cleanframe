import React, { useMemo, useState } from 'react';
import {
  Search,
  MapPin,
  AlertTriangle,
  ShieldAlert,
  Info,
  Copy,
  Check,
} from 'lucide-react';
import type {
  CleanMode,
  ImageAnalysisResult,
  MetadataCategory,
  MetadataEntry,
  MetadataRiskLevel,
} from '@/src/types/metadata';

interface MetadataTableProps {
  analysis: ImageAnalysisResult;
  mode: CleanMode;
  keptEntryIds: string[];
  onToggleKeepEntry: (id: string) => void;
  onSetKeptEntryIds: (ids: string[]) => void;
  onSwitchToSelective: () => void;
}

type FilterKey =
  | 'all'
  | 'exif'
  | 'gps'
  | 'ai_params'
  | 'xmp'
  | 'iptc'
  | 'c2pa'
  | 'png_chunk'
  | 'other';

const FILTER_TABS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'exif', label: 'EXIF' },
  { key: 'gps', label: 'GPS' },
  { key: 'ai_params', label: 'AI Params' },
  { key: 'xmp', label: 'XMP' },
  { key: 'iptc', label: 'IPTC' },
  { key: 'c2pa', label: 'C2PA' },
  { key: 'png_chunk', label: 'PNG Chunks' },
  { key: 'other', label: 'Software & ICC' },
];

function matchesFilter(cat: MetadataCategory, filter: FilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'other') return cat === 'software' || cat === 'icc' || cat === 'comment';
  return cat === filter;
}

const RiskIndicator: React.FC<{ risk: MetadataRiskLevel }> = ({ risk }) => {
  if (risk === 'high') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-red-700 whitespace-nowrap">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        High Risk
      </span>
    );
  }
  if (risk === 'medium') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        Medium
      </span>
    );
  }
  if (risk === 'low') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 whitespace-nowrap">
        <Info className="w-4 h-4 shrink-0" />
        Low
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-slate-500 whitespace-nowrap">
      <Info className="w-4 h-4 shrink-0" />
      Info
    </span>
  );
};

export const MetadataTable: React.FC<MetadataTableProps> = ({
  analysis,
  mode,
  keptEntryIds,
  onToggleKeepEntry,
  onSetKeptEntryIds,
  onSwitchToSelective,
}) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const keptSet = useMemo(() => new Set(keptEntryIds), [keptEntryIds]);

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = {
      all: analysis.entries.length,
      exif: 0,
      gps: 0,
      ai_params: 0,
      xmp: 0,
      iptc: 0,
      c2pa: 0,
      png_chunk: 0,
      other: 0,
    };
    for (const e of analysis.entries) {
      if (e.category === 'software' || e.category === 'icc' || e.category === 'comment') {
        c.other++;
      } else if (e.category in c) {
        c[e.category as FilterKey]++;
      }
    }
    return c;
  }, [analysis.entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analysis.entries.filter((e) => {
      if (!matchesFilter(e.category, filter)) return false;
      if (!q) return true;
      return (
        e.key.toLowerCase().includes(q) ||
        e.value.toLowerCase().includes(q) ||
        e.group.toLowerCase().includes(q)
      );
    });
  }, [analysis.entries, filter, search]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const applyPreset = (preset: 'strip_all' | 'strip_high_risk' | 'keep_icc_copyright') => {
    if (mode !== 'selective') onSwitchToSelective();
    if (preset === 'strip_all') {
      onSetKeptEntryIds([]);
    } else if (preset === 'strip_high_risk') {
      onSetKeptEntryIds(
        analysis.entries
          .filter((e) => e.risk !== 'high' && e.category !== 'gps' && e.category !== 'ai_params')
          .map((e) => e.id)
      );
    } else {
      onSetKeptEntryIds(
        analysis.entries
          .filter(
            (e) =>
              e.category === 'icc' ||
              e.key.toLowerCase().includes('copyright') ||
              e.key.toLowerCase().includes('artist')
          )
          .map((e) => e.id)
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* GPS Coordinates Alert */}
      {analysis.gps && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <MapPin className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-900">
                Embedded GPS Coordinates Detected
              </p>
              <p className="text-sm font-mono text-red-800 mt-0.5 tabular-nums">
                {analysis.gps.formatted}
                {analysis.gps.altitude != null ? ` · Altitude: ${analysis.gps.altitude.toFixed(1)} m` : ''}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-red-700">
            Stripped automatically in Complete Strip mode
          </span>
        </div>
      )}

      {/* AI Generation Parameters Spotlight */}
      {analysis.aiParams.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Extracted AI Generation Parameters
              </h3>
              <p className="text-sm text-slate-500 mt-0.5">
                Tool detected:{' '}
                <span className="font-medium text-slate-800">{analysis.aiParams[0].tool}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('ai-raw', analysis.aiParams[0].rawText)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedId === 'ai-raw' ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy Raw Prompt
                </>
              )}
            </button>
          </div>

          {analysis.aiParams[0].positivePrompt && (
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Positive Prompt</p>
              <p className="text-sm font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed break-words">
                {analysis.aiParams[0].positivePrompt}
              </p>
            </div>
          )}

          {analysis.aiParams[0].negativePrompt && (
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Negative Prompt</p>
              <p className="text-sm font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed break-words">
                {analysis.aiParams[0].negativePrompt}
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4 pt-1">
            {[
              { label: 'Model', value: analysis.aiParams[0].model },
              { label: 'Sampler', value: analysis.aiParams[0].sampler },
              { label: 'Steps', value: analysis.aiParams[0].steps },
              { label: 'CFG Scale', value: analysis.aiParams[0].cfgScale },
              { label: 'Seed', value: analysis.aiParams[0].seed },
              { label: 'Model Hash', value: analysis.aiParams[0].modelHash },
            ]
              .filter((item) => item.value)
              .map((item) => (
                <div key={item.label} className="border-t border-slate-100 pt-2.5">
                  <p className="text-xs text-slate-500">{item.label}</p>
                  <p
                    className="text-sm font-mono font-medium text-slate-900 truncate mt-0.5"
                    title={item.value}
                  >
                    {item.value}
                  </p>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* C2PA Content Credentials Summary */}
      {analysis.c2paClaims.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            C2PA Content Credentials Manifest
          </h3>
          {analysis.c2paClaims.map((c, idx) => (
            <div
              key={idx}
              className="text-sm text-slate-700 space-y-1.5 border-t border-slate-100 pt-3 first:border-t-0 first:pt-0"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Source: <span className="font-mono text-slate-900">{c.source}</span>
                </span>
                {c.claimGenerator && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      Generator:{' '}
                      <span className="font-medium text-slate-900">{c.claimGenerator}</span>
                    </span>
                  </>
                )}
                {c.digitalSourceType && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      DigitalSourceType:{' '}
                      <span className="font-mono text-slate-900">{c.digitalSourceType}</span>
                    </span>
                  </>
                )}
              </div>
              {c.actions.length > 0 && (
                <p className="text-slate-600">
                  Actions: <span className="font-mono">{c.actions.join(', ')}</span>
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Filter & Selective Controls Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter metadata keys or values..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyPreset('strip_all')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Uncheck All
              </button>
              <button
                type="button"
                onClick={() => applyPreset('keep_icc_copyright')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Keep ICC &amp; Copyright
              </button>
              <button
                type="button"
                onClick={() => applyPreset('strip_high_risk')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Strip High-Risk Only
              </button>
            </div>
          </div>

          {/* Category Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.filter((t) => t.key === 'all' || counts[t.key] > 0).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label} ({counts[tab.key]})
              </button>
            ))}
          </div>
        </div>

        {/* Metadata Table */}
        {filteredEntries.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-base font-medium text-slate-900">
              {analysis.entries.length === 0
                ? 'No embedded metadata fields detected'
                : 'No metadata entries match your filter'}
            </p>
            <p className="text-sm text-slate-500 mt-1.5">
              {analysis.entries.length === 0
                ? 'This image container contains no EXIF, XMP, IPTC, C2PA, or text chunks. You can still run pixel reconstruction to guarantee a fresh buffer.'
                : 'Try clearing the search query or switching category tabs.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  {mode === 'selective' && (
                    <th className="py-3 pl-4 pr-2 w-24 whitespace-nowrap">Keep</th>
                  )}
                  <th className="py-3 px-4 whitespace-nowrap">Field / Tag</th>
                  <th className="py-3 px-4">Value</th>
                  <th className="py-3 px-4 whitespace-nowrap">Source</th>
                  <th className="py-3 px-4 whitespace-nowrap">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredEntries.map((entry: MetadataEntry) => {
                  const isKept = mode === 'selective' && keptSet.has(entry.id);
                  return (
                    <tr
                      key={entry.id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        mode === 'selective' && !isKept ? 'opacity-70' : ''
                      }`}
                    >
                      {mode === 'selective' && (
                        <td className="py-3 pl-4 pr-2 align-top">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={isKept}
                              onChange={() => onToggleKeepEntry(entry.id)}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
                            />
                            <span className="text-xs font-medium text-slate-700">
                              {isKept ? 'Keep' : 'Strip'}
                            </span>
                          </label>
                        </td>
                      )}
                      <td className="py-3 px-4 align-top font-medium text-slate-900 whitespace-nowrap">
                        <div>{entry.key}</div>
                        <div className="text-xs font-normal text-slate-500 mt-0.5">{entry.group}</div>
                      </td>
                      <td className="py-3 px-4 align-top font-mono text-sm text-slate-700 max-w-md break-words">
                        <div className="line-clamp-4" title={entry.value}>
                          {entry.value}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top text-slate-500 whitespace-nowrap font-mono text-xs">
                        {entry.sourceContainer ?? entry.category.toUpperCase()}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <RiskIndicator risk={entry.risk} />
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
