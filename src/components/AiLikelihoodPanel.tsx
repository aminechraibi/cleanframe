import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Info, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { AiAssessment } from '@/src/types/metadata';

interface AiLikelihoodPanelProps {
  assessment: AiAssessment;
}

export const AiLikelihoodPanel: React.FC<AiLikelihoodPanelProps> = ({ assessment }) => {
  const [expanded, setExpanded] = useState(true);

  const isHighAi = assessment.likelihoodPercent >= 70;
  const isLowAi = assessment.likelihoodPercent <= 30;

  const barColor = isHighAi
    ? 'bg-red-600'
    : isLowAi
    ? 'bg-emerald-600'
    : 'bg-amber-600';

  const textTone = isHighAi
    ? 'text-red-700'
    : isLowAi
    ? 'text-emerald-700'
    : 'text-amber-700';

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">AI-Generation Estimate</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Confidence: <span className="font-medium text-slate-800">{assessment.confidence}</span>
          </p>
        </div>
        <div className="text-right">
          <div className={`text-3xl font-bold font-mono tabular-nums ${textTone}`}>
            {assessment.likelihoodPercent}%
          </div>
        </div>
      </div>

      {/* Linear Gauge */}
      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden mb-4">
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${assessment.likelihoodPercent}%` }}
        />
      </div>

      <div className="flex items-start gap-2.5 mb-4">
        {isHighAi ? (
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
        ) : isLowAi ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        )}
        <div>
          <p className="text-sm font-semibold text-slate-900">{assessment.verdict}</p>
          <p className="text-sm text-slate-600 leading-relaxed mt-1">{assessment.summary}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between pt-3.5 border-t border-slate-100 text-sm font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
      >
        <span>Supporting Evidence ({assessment.signals.length})</span>
        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {expanded && (
        <div className="mt-3 divide-y divide-slate-100">
          {assessment.signals.map((sig) => (
            <div key={sig.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{sig.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{sig.category}</p>
                </div>
                <span
                  className={`text-sm font-mono tabular-nums shrink-0 font-semibold ${
                    sig.direction === 'ai'
                      ? 'text-red-700'
                      : sig.direction === 'camera'
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                  }`}
                >
                  {sig.impact > 0 ? `+${sig.impact}%` : sig.impact < 0 ? `${sig.impact}%` : 'Info'}
                </span>
              </div>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{sig.detail}</p>
              {sig.evidence && (
                <p className="text-xs font-mono text-slate-600 mt-2 break-all bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200/70">
                  {sig.evidence}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
