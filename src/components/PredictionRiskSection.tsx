import { useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Info, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import type {
  FastApiForecastResponse,
  ModelHealthResponse,
  ModelHistoryEntry,
  RiskLevel,
  SolarTelemetryResponse,
} from '../types/solar';

interface PredictionRiskSectionProps {
  data: SolarTelemetryResponse | null;
  modelHealth?: ModelHealthResponse | null;
  modelHistory?: ModelHistoryEntry[];
  onOpenAlerts: () => void;
  onRefreshForecast?: () => void;
}

function getRiskVisuals(riskLevel: RiskLevel) {
  switch (riskLevel) {
    case 'Critical':
      return {
        text: 'text-rose-600 dark:text-rose-400',
        border: 'border-rose-300 dark:border-rose-700/70',
        bg: 'bg-rose-50 dark:bg-rose-950/30',
        bar: 'bg-rose-500',
        Icon: ShieldAlert,
        rangeNote: '>= 65% model probability',
      };
    case 'High':
      return {
        text: 'text-teal-600 dark:text-teal-400',
        border: 'border-orange-300 dark:border-orange-700/70',
        bg: 'bg-orange-50 dark:bg-orange-950/30',
        bar: 'bg-teal-500',
        Icon: AlertTriangle,
        rangeNote: '35% – 64.9% model probability',
      };
    case 'Moderate':
      return {
        text: 'text-amber-700 dark:text-teal-300',
        border: 'border-amber-300 dark:border-amber-700/70',
        bg: 'bg-amber-50 dark:bg-amber-950/25',
        bar: 'bg-teal-400',
        Icon: Info,
        rangeNote: '15% – 34.9% model probability',
      };
    default:
      return {
        text: 'text-emerald-700 dark:text-emerald-400',
        border: 'border-emerald-300 dark:border-emerald-800/70',
        bg: 'bg-emerald-50 dark:bg-emerald-950/20',
        bar: 'bg-emerald-500',
        Icon: ShieldCheck,
        rangeNote: '< 15% model probability',
      };
  }
}

export function PredictionRiskSection({
  data,
  modelHealth = null,
  modelHistory = [],
  onOpenAlerts,
  onRefreshForecast,
}: PredictionRiskSectionProps) {
  const [runningForecast, setRunningForecast] = useState(false);
  const [runFeedback, setRunFeedback] = useState<string | null>(null);

  if (!data) return null;

  const { prediction, evaluation } = data;
  const probPct = prediction.predictedProbability24h * 100;
  const logRegPct =
    prediction.logRegProbability24h !== undefined ? prediction.logRegProbability24h * 100 : null;
  const persPct = prediction.persistenceBaseline24h * 100;
  const [ciLow, ciHigh] = prediction.confidenceInterval95;
  const visuals = getRiskVisuals(prediction.riskLevel);
  const RiskIcon = visuals.Icon;
  const modelReady = modelHealth ? modelHealth.modelLoaded : true;
  const statusLabel =
    !modelReady
      ? 'Untrained'
      : prediction.dataQualityStatus === 'stale'
        ? 'Stale Input'
        : 'Ready';

  const maxAbsContrib = Math.max(
    0.25,
    ...prediction.contributingFactors.map((f) => Math.abs(f.contributionLogOdds))
  );

  const handleRunLiveForecast = async () => {
    setRunningForecast(true);
    setRunFeedback(null);
    try {
      const res = await fetch('/forecast/run', { method: 'POST' });
      const body = (await res.json()) as FastApiForecastResponse;
      if (!res.ok || body.probability === null) {
        throw new Error(body.error || `Forecast run failed (HTTP ${res.status})`);
      }
      const lrText =
        body.logistic_regression_probability !== null
          ? ` · LogReg ${(body.logistic_regression_probability * 100).toFixed(1)}%`
          : '';
      setRunFeedback(
        `Live inference completed at ${body.issued_at.slice(11, 19)} UTC — GBDT ${(body.probability * 100).toFixed(1)}%${lrText} (${body.risk_level}).`
      );
      onRefreshForecast?.();
    } catch (err) {
      setRunFeedback(err instanceof Error ? err.message : 'Unable to execute live forecast.');
    } finally {
      setRunningForecast(false);
    }
  };

  return (
    <section id="ai-predictions" className="py-10">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 pb-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
              24-Hour M-Class+ Flare Forecast Engine
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-[#ECF4F6] tracking-tight">
              AI Prediction &amp; Risk Intelligence
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Calibrated probability of an M1.0 or stronger solar flare within the next 24 hours,
              comparing GBDT, Balanced Logistic Regression, and empirical Persistence.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start">
            <button
              type="button"
              onClick={handleRunLiveForecast}
              disabled={runningForecast}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold hover:brightness-105 disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {runningForecast ? 'Scoring Live Telemetry...' : 'Run Live Forecast'}
            </button>
            <button
              type="button"
              onClick={onOpenAlerts}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Configure Risk Alerts
            </button>
          </div>
        </div>

        {runFeedback && (
          <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 text-xs font-mono text-slate-700 dark:text-slate-200">
            {runFeedback}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-500 dark:text-slate-400">
                  Horizon: Next {prediction.horizonHours}h · {prediction.modelVersion ?? evaluation.modelVersion ?? 'GBDT'}
                </span>
                <span
                  className={
                    statusLabel === 'Ready'
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-teal-300 font-semibold'
                  }
                >
                  {statusLabel} · Obs {prediction.latestInputObservationTimestamp?.slice(11, 16) ?? prediction.modelUpdatedAt.slice(11, 16)} UTC
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                    AI Predicted M+ Probability
                  </p>
                  <p className="font-mono text-5xl font-bold text-slate-900 dark:text-[#ECF4F6] tabular-nums">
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
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {visuals.rangeNote}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs font-mono text-slate-500 dark:text-slate-400">
                  <span>95% Confidence Interval</span>
                  <span className="text-slate-800 dark:text-slate-200 tabular-nums">
                    {(ciLow * 100).toFixed(1)}% – {(ciHigh * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="relative h-3 bg-slate-100 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-full overflow-hidden">
                  <div
                    className="absolute top-0 bottom-0 bg-teal-500/25"
                    style={{
                      left: `${Math.max(0, ciLow * 100)}%`,
                      width: `${Math.max(2, (ciHigh - ciLow) * 100)}%`,
                    }}
                  />
                  <div
                    className={`absolute top-0 bottom-0 w-1.5 ${visuals.bar}`}
                    style={{ left: `${Math.min(98.5, Math.max(0.5, probPct))}%` }}
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800/80">
                  {logRegPct !== null && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        Balanced Logistic Regression (24h)
                      </span>
                      <span className="font-mono text-violet-600 dark:text-violet-400 font-semibold tabular-nums">
                        {logRegPct.toFixed(1)}%
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      Persistence Baseline (24h analog)
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold tabular-nums">
                      {persPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
                {prediction.summaryNote}
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <span className="font-semibold text-slate-900 dark:text-slate-200">
                Threshold Notice:{' '}
              </span>
              {prediction.disclaimer}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-6 space-y-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
                Important Contributing Factors
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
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
                      <span className="text-slate-800 dark:text-slate-200 font-medium truncate">
                        {factor.label}
                      </span>
                      <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                        <span className="text-slate-500 dark:text-slate-400">
                          {factor.formattedValue}
                        </span>
                        <span
                          className={
                            isElevating
                              ? 'text-teal-600 dark:text-teal-400'
                              : isReducing
                                ? 'text-sky-600 dark:text-sky-500 dark:text-sky-400'
                                : 'text-slate-400'
                          }
                        >
                          {factor.contributionLogOdds >= 0 ? '+' : ''}
                          {factor.contributionLogOdds.toFixed(3)} log-odds
                        </span>
                      </div>
                    </div>
                    <div className="h-2 bg-slate-100 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800/80 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isElevating
                            ? 'bg-teal-500'
                            : isReducing
                              ? 'bg-sky-400'
                              : 'bg-slate-400 dark:bg-slate-600'
                        }`}
                        style={{ width: `${Math.max(4, pctWidth)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-200">
                  Model Architecture &amp; Honest Limitations
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {evaluation.algorithm}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                {evaluation.limitations.map((lim, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                    <span>{lim}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {(evaluation.featureImportance?.length || modelHistory.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {evaluation.featureImportance && evaluation.featureImportance.length > 0 && (
              <div className="lg:col-span-5 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#ECF4F6]">
                    Global GBDT Feature Gain Importance
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Share of training split gain across {evaluation.trainSamples.toLocaleString()} NGDC hourly windows
                  </p>
                </div>
                <div className="space-y-2">
                  {evaluation.featureImportance.slice(0, 7).map((item) => (
                    <div key={item.feature} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-700 dark:text-slate-200">{item.feature}</span>
                        <span className="text-teal-700 dark:text-teal-400 tabular-nums">
                          {(item.importance * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 dark:bg-[#060A0D] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] rounded-full"
                          style={{ width: `${Math.max(4, item.importance * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#ECF4F6]">
                    Live Model Prediction Log (/api/model/history)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Hourly forecasts scored from validated NOAA GOES telemetry using saved artifacts
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 font-mono text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 px-3">Timestamp UTC</th>
                      <th className="py-2 px-3 text-right">GBDT 24h</th>
                      <th className="py-2 px-3 text-right">LogReg 24h</th>
                      <th className="py-2 px-3 text-right">Persistence</th>
                      <th className="py-2 px-3">Risk</th>
                      <th className="py-2 px-3">Quality</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                    {modelHistory.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                          Recording initial forecast history checkpoints...
                        </td>
                      </tr>
                    ) : (
                      modelHistory.slice(0, 6).map((h) => (
                        <tr key={h.predictionTimestamp}>
                          <td className="py-2 px-3">{h.predictionTimestamp.slice(0, 16).replace('T', ' ')}</td>
                          <td className="py-2 px-3 text-right text-teal-700 dark:text-teal-400 font-semibold">
                            {(h.probabilityMPlus24h * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 px-3 text-right text-violet-600 dark:text-violet-400">
                            {h.logRegProbability24h !== undefined
                              ? `${(h.logRegProbability24h * 100).toFixed(1)}%`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-sky-600 dark:text-sky-500 dark:text-sky-400">
                            {(h.persistenceBaseline24h * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 px-3 font-sans">{h.riskCategory}</td>
                          <td className="py-2 px-3">{h.dataQualityStatus}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
