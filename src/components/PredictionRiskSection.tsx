import { AlertTriangle, Bell, CheckCircle2, Info, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { RiskLevel, SolarTelemetryResponse } from '../types/solar';

interface PredictionRiskSectionProps {
  data: SolarTelemetryResponse | null;
  onOpenAlerts: () => void;
}

function getRiskVisuals(riskLevel: RiskLevel) {
  switch (riskLevel) {
    case 'Critical':
      return {
        text: 'text-rose-400',
        border: 'border-rose-700/70',
        bg: 'bg-rose-950/30',
        bar: 'bg-rose-500',
        Icon: ShieldAlert,
        rangeNote: '>= 65% model probability',
      };
    case 'High':
      return {
        text: 'text-orange-400',
        border: 'border-orange-700/70',
        bg: 'bg-orange-950/30',
        bar: 'bg-orange-500',
        Icon: AlertTriangle,
        rangeNote: '35% – 64.9% model probability',
      };
    case 'Moderate':
      return {
        text: 'text-amber-300',
        border: 'border-amber-700/70',
        bg: 'bg-amber-950/25',
        bar: 'bg-amber-400',
        Icon: Info,
        rangeNote: '15% – 34.9% model probability',
      };
    default:
      return {
        text: 'text-emerald-400',
        border: 'border-emerald-800/70',
        bg: 'bg-emerald-950/20',
        bar: 'bg-emerald-500',
        Icon: ShieldCheck,
        rangeNote: '< 15% model probability',
      };
  }
}

export function PredictionRiskSection({ data, onOpenAlerts }: PredictionRiskSectionProps) {
  if (!data) return null;

  const { prediction, evaluation } = data;
  const probPct = prediction.predictedProbability24h * 100;
  const persPct = prediction.persistenceBaseline24h * 100;
  const [ciLow, ciHigh] = prediction.confidenceInterval95;
  const visuals = getRiskVisuals(prediction.riskLevel);
  const RiskIcon = visuals.Icon;

  const maxAbsContrib = Math.max(
    0.25,
    ...prediction.contributingFactors.map((f) => Math.abs(f.contributionLogOdds))
  );

  return (
    <section
      id="ai-predictions"
      className="border-t border-slate-800/80 bg-[#080C16]/70 py-16"
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800/80 pb-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono uppercase tracking-wider text-amber-400">
              24-Hour M-Class+ Flare Forecast Engine
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-50 tracking-tight">
              AI Prediction &amp; Risk Intelligence
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Calibrated probability of an M1.0 or stronger solar flare within the next 24 hours,
              with statistical confidence intervals and per-feature log-odds attribution.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenAlerts}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F1623] border border-slate-700 text-xs font-semibold text-slate-100 hover:border-amber-400/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start"
          >
            <Bell className="w-4 h-4 text-amber-400" />
            Configure Risk Alerts
          </button>
        </div>

        {/* Primary Forecast & Attribution Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Probability + Risk Tier + Confidence Interval (5 cols) */}
          <div className="lg:col-span-5 bg-[#0F1623] border border-slate-800/90 rounded-lg p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-mono text-slate-400">
                  Forecast Horizon: Next {prediction.horizonHours} Hours
                </span>
                <span className="text-xs font-mono text-slate-400">
                  Updated {prediction.modelUpdatedAt.slice(11, 16)} UTC
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-400 mb-1">AI Predicted M+ Probability</p>
                  <p className="font-mono text-5xl font-bold text-slate-50 tabular-nums">
                    {probPct.toFixed(1)}
                    <span className="text-2xl text-slate-400 ml-1">%</span>
                  </p>
                </div>

                <div
                  className={`px-3.5 py-2.5 rounded-lg border ${visuals.border} ${visuals.bg} flex items-center gap-2.5`}
                >
                  <RiskIcon className={`w-5 h-5 shrink-0 ${visuals.text}`} />
                  <div>
                    <div className={`text-sm font-semibold ${visuals.text}`}>
                      {prediction.riskLevel} Risk
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">{visuals.rangeNote}</div>
                  </div>
                </div>
              </div>

              {/* Confidence Interval & Persistence Marker */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                  <span>95% Confidence Interval</span>
                  <span className="text-slate-200 tabular-nums">
                    {(ciLow * 100).toFixed(1)}% – {(ciHigh * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="relative h-3 bg-[#06080F] border border-slate-800 rounded-full overflow-hidden">
                  {/* CI Range Band */}
                  <div
                    className="absolute top-0 bottom-0 bg-amber-500/25"
                    style={{
                      left: `${Math.max(0, ciLow * 100)}%`,
                      width: `${Math.max(2, (ciHigh - ciLow) * 100)}%`,
                    }}
                  />
                  {/* Point Estimate Marker */}
                  <div
                    className={`absolute top-0 bottom-0 w-1.5 ${visuals.bar}`}
                    style={{ left: `${Math.min(98.5, Math.max(0.5, probPct))}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-800/80">
                  <span className="text-slate-400">Persistence Baseline (24h analog)</span>
                  <span className="font-mono text-slate-200 font-semibold tabular-nums">
                    {persPct.toFixed(1)}%
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed pt-1">{prediction.summaryNote}</p>
            </div>

            {/* Non-NOAA Warning Disclaimer */}
            <div className="bg-[#080C16] border border-slate-800 rounded-lg p-3.5 text-xs text-slate-400 leading-relaxed">
              <span className="font-semibold text-slate-200">Threshold Notice: </span>
              {prediction.disclaimer}
            </div>
          </div>

          {/* Right: Top Contributing Physical Factors (7 cols) */}
          <div className="lg:col-span-7 bg-[#0F1623] border border-slate-800/90 rounded-lg p-6 space-y-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-slate-100">
                Important Contributing Factors
              </h3>
              <p className="text-xs text-slate-400">
                Real-time standardized feature attribution (log-odds impact on 24h flare probability)
              </p>
            </div>

            <div className="space-y-3.5">
              {prediction.contributingFactors.map((factor) => {
                const pctWidth = Math.min(
                  100,
                  (Math.abs(factor.contributionLogOdds) / maxAbsContrib) * 100
                );
                const isElevating = factor.direction === 'elevates';
                const isReducing = factor.direction === 'reduces';
                return (
                  <div key={factor.feature} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-4 text-xs">
                      <span className="text-slate-200 font-medium truncate">{factor.label}</span>
                      <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                        <span className="text-slate-400">{factor.formattedValue}</span>
                        <span
                          className={
                            isElevating
                              ? 'text-orange-400'
                              : isReducing
                                ? 'text-sky-400'
                                : 'text-slate-400'
                          }
                        >
                          {factor.contributionLogOdds >= 0 ? '+' : ''}
                          {factor.contributionLogOdds.toFixed(3)} log-odds
                        </span>
                      </div>
                    </div>
                    <div className="h-2 bg-[#06080F] border border-slate-800/80 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isElevating
                            ? 'bg-orange-500'
                            : isReducing
                              ? 'bg-sky-500'
                              : 'bg-slate-600'
                        }`}
                        style={{ width: `${Math.max(4, pctWidth)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Model Transparency & Limitations */}
            <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  Model Architecture &amp; Honest Limitations
                </span>
                <span className="font-mono text-slate-400">
                  {evaluation.algorithm}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-400">
                {evaluation.limitations.map((lim, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-400/80 shrink-0 mt-0.5" />
                    <span>{lim}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
