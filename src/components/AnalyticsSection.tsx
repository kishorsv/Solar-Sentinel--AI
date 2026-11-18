import { useState } from 'react';
import { BookmarkPlus, Check, Download, FileJson } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { savePredictionSnapshot } from '../lib/firestoreStore';
import type { SolarTelemetryResponse } from '../types/solar';

interface AnalyticsSectionProps {
  data: SolarTelemetryResponse | null;
  onRequireSignIn: () => void;
}

export function AnalyticsSection({ data, onRequireSignIn }: AnalyticsSectionProps) {
  const { user } = useAuth();
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [snapshotSavedMsg, setSnapshotSavedMsg] = useState<string | null>(null);

  if (!data) return null;

  const { evaluation, prediction, currentFlux } = data;
  const aiM = evaluation.aiMetrics;
  const persM = evaluation.persistenceMetrics;

  const calibrationChartData = evaluation.calibrationBins.map((bin) => ({
    ...bin,
    predictedPct: Number((bin.meanPredicted * 100).toFixed(1)),
    observedPct: Number((bin.observedFrequency * 100).toFixed(1)),
    idealPct: Number((bin.binMidpoint * 100).toFixed(1)),
  }));

  const backtestChartData = evaluation.backtestTimeline.map((pt) => ({
    label: `${pt.timestamp.slice(5, 10)} ${pt.timestamp.slice(11, 16)}`,
    aiPct: Number((pt.aiProbability * 100).toFixed(1)),
    persPct: Number((pt.persistenceProbability * 100).toFixed(1)),
    actualEventPct: pt.actualMPlusNext24h === 1 ? 96 : null,
    actualMPlusNext24h: pt.actualMPlusNext24h,
    cCountPast24h: pt.cCountPast24h,
  }));

  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      currentFlux,
      prediction,
      evaluation,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solar-sentinel-intelligence-${data.fetchedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSnapshot = async () => {
    if (!user || !user.emailVerified) {
      onRequireSignIn();
      return;
    }
    setSavingSnapshot(true);
    setSnapshotSavedMsg(null);
    try {
      await savePredictionSnapshot(user.uid, {
        title: `24h Forecast (${prediction.riskLevel}) — ${data.fetchedAt.slice(0, 16).replace('T', ' ')} UTC`,
        predictedProbabilityPct: prediction.predictedProbability24h * 100,
        persistenceBaselinePct: prediction.persistenceBaseline24h * 100,
        riskLevel: prediction.riskLevel,
        modelVersion: prediction.modelVersion || 'solar-sentinel-gbdt-v2.0',
        brierScore: aiM.brierScore,
        tss: aiM.tss,
        currentFluxWm2: currentFlux.longFluxWm2,
        predictionTimestamp: data.fetchedAt,
      });
      setSnapshotSavedMsg('Snapshot saved to your account.');
      setTimeout(() => setSnapshotSavedMsg(null), 4000);
    } catch (err) {
      console.error('Failed to save snapshot:', err);
    } finally {
      setSavingSnapshot(false);
    }
  };

  return (
    <section id="analytics" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-200 dark:border-slate-800/80 pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
            Out-of-Time Scientific Verification
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-[#F5F7FF] tracking-tight">
            Model Performance &amp; Historical Analytics
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Strict chronological evaluation ({evaluation.trainSamples.toLocaleString()} train /{' '}
            {evaluation.splits ? `${evaluation.splits.embargoHours}h embargo / ${evaluation.splits.validationSamples.toLocaleString()} validation / ${evaluation.splits.embargoHours}h embargo / ` : '24h embargo / '}
            {evaluation.testSamples.toLocaleString()} untouched holdout test windows) on multi-year NOAA NGDC GOES data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/api/solar/report.csv"
            download
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-[#FF7518] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#FF7518]" />
            Download CSV Report
          </a>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-[#37BFFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-[#37BFFF]" />
            Download JSON
          </button>
          <button
            type="button"
            onClick={handleSaveSnapshot}
            disabled={savingSnapshot}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold hover:brightness-105 disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {snapshotSavedMsg ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Saved
              </>
            ) : (
              <>
                <BookmarkPlus className="w-3.5 h-3.5" />
                {savingSnapshot ? 'Saving...' : 'Save Snapshot'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Verification Comparison Table + Calibration Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
              AI Model vs Persistence Baseline (Holdout Test Split)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Positive M/X event rate in test window: {(evaluation.testPositiveRate * 100).toFixed(1)}%
            </p>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Verification Metric</th>
                  <th className="py-2.5 px-3 font-medium text-right">Solar Sentinel AI</th>
                  <th className="py-2.5 px-3 font-medium text-right">Persistence Baseline</th>
                  <th className="py-2.5 px-3 font-medium text-right">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    Brier Score (lower is better)
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#FF7518] dark:text-[#FFC857] font-semibold">
                    {aiM.brierScore.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.brierScore.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400">
                    {aiM.brierSkillScore !== undefined
                      ? `${aiM.brierSkillScore >= 0 ? '+' : ''}${(aiM.brierSkillScore * 100).toFixed(1)}% BSS`
                      : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    True Skill Statistic (TSS = TPR - FPR)
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#FF7518] dark:text-[#FFC857] font-semibold">
                    {aiM.tss.toFixed(3)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.tss.toFixed(3)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400">
                    {aiM.tss - persM.tss >= 0 ? '+' : ''}
                    {(aiM.tss - persM.tss).toFixed(3)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    ROC-AUC / PR-AUC
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {aiM.rocAuc.toFixed(3)} / {aiM.prAuc !== undefined ? aiM.prAuc.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.rocAuc.toFixed(3)} / {persM.prAuc !== undefined ? persM.prAuc.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-sky-600 dark:text-[#37BFFF]">
                    {aiM.rocAuc - persM.rocAuc >= 0 ? '+' : ''}
                    {(aiM.rocAuc - persM.rocAuc).toFixed(3)} ROC
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    Precision / Recall / False Alarm Rate
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {(aiM.precision * 100).toFixed(0)}% / {(aiM.recall * 100).toFixed(0)}% /{' '}
                    {aiM.falseAlarmRate !== undefined ? `${(aiM.falseAlarmRate * 100).toFixed(1)}%` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {(persM.precision * 100).toFixed(0)}% / {(persM.recall * 100).toFixed(0)}% /{' '}
                    {persM.falseAlarmRate !== undefined ? `${(persM.falseAlarmRate * 100).toFixed(1)}%` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                    τ = {(aiM.threshold * 100).toFixed(0)}%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {evaluation.splits && evaluation.validationMetrics && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div>
                <div className="text-slate-500 dark:text-slate-400 font-sans">Train Window (60%)</div>
                <div className="text-slate-800 dark:text-slate-200 mt-0.5">
                  {evaluation.splits.trainPeriod[0].slice(0, 10)} → {evaluation.splits.trainPeriod[1].slice(0, 10)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400 font-sans">Validation (20% · τ &amp; Platt fit)</div>
                <div className="text-slate-800 dark:text-slate-200 mt-0.5">
                  Brier {evaluation.validationMetrics.brierScore.toFixed(4)} · TSS {evaluation.validationMetrics.tss.toFixed(3)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400 font-sans">Untouched Test (20%)</div>
                <div className="text-[#FF7518] dark:text-[#FFC857] mt-0.5">
                  {evaluation.splits.testPeriod[0].slice(0, 10)} → {evaluation.splits.testPeriod[1].slice(0, 10)}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 pt-1 text-xs font-mono">
            <div className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
              <div className="text-[#FF7518] dark:text-[#FFC857] font-sans font-semibold">
                AI Holdout Matrix
              </div>
              <div className="text-slate-700 dark:text-slate-300 tabular-nums">
                TP: {aiM.confusionMatrix.tp} · FP: {aiM.confusionMatrix.fp}
              </div>
              <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                FN: {aiM.confusionMatrix.fn} · TN: {aiM.confusionMatrix.tn}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
              <div className="text-slate-800 dark:text-slate-300 font-sans font-semibold">
                Persistence Matrix
              </div>
              <div className="text-slate-700 dark:text-slate-300 tabular-nums">
                TP: {persM.confusionMatrix.tp} · FP: {persM.confusionMatrix.fp}
              </div>
              <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                FN: {persM.confusionMatrix.fn} · TN: {persM.confusionMatrix.tn}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
              Probability Calibration Curve
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Observed M+ frequency vs Platt-calibrated AI probability bins (ideal = diagonal)
            </p>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={calibrationChartData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" />
                <XAxis dataKey="binLabel" stroke="#64748B" tick={{ fontSize: 11 }} />
                <YAxis
                  domain={[0, 100]}
                  stroke="#64748B"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${v}%`}
                  width={42}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const b = payload[0].payload;
                    return (
                      <div className="bg-[#03040A] border border-slate-700 rounded-lg p-2.5 text-xs font-mono space-y-1 text-slate-100">
                        <div className="text-slate-200">Bin {b.binLabel} (n={b.count})</div>
                        <div className="text-[#FFC857]">Mean Predicted: {b.predictedPct}%</div>
                        <div className="text-[#37BFFF]">Observed M+ Freq: {b.observedPct}%</div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="idealPct"
                  name="Ideal Calibration"
                  stroke="#64748B"
                  strokeDasharray="5 5"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="observedPct"
                  name="Observed M+ Freq (%)"
                  stroke="#37BFFF"
                  strokeWidth={2}
                  dot={{ r: 4, fill: '#37BFFF' }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedPct"
                  name="AI Predicted (%)"
                  stroke="#FF7518"
                  strokeWidth={2}
                  dot={{ r: 4, fill: '#FF7518' }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Actual vs Predicted Holdout Timeline */}
      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
            Actual vs Predicted Holdout Timeline (Out-of-Time Verification)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            AI 24h probability vs persistence baseline; crimson markers indicate windows where an M+ flare occurred within 24h
          </p>
        </div>

        <div className="h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={backtestChartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" stroke="#64748B" tick={{ fontSize: 11 }} minTickGap={34} />
              <YAxis
                domain={[0, 100]}
                stroke="#64748B"
                tick={{ fontSize: 11 }}
                tickFormatter={(v) => `${v}%`}
                width={42}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0].payload;
                  return (
                    <div className="bg-[#03040A] border border-slate-700 rounded-lg p-3 text-xs font-mono space-y-1 text-slate-100">
                      <div className="text-slate-200">{pt.label} UTC</div>
                      <div className="text-[#FFC857]">AI Probability: {pt.aiPct}%</div>
                      <div className="text-[#37BFFF]">Persistence: {pt.persPct}%</div>
                      <div className={pt.actualMPlusNext24h ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
                        Actual M+ in next 24h: {pt.actualMPlusNext24h ? 'YES' : 'No'}
                      </div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <ReferenceLine y={aiM.threshold * 100} stroke="#FF7518" strokeDasharray="3 3" strokeOpacity={0.5} />
              <Line
                type="monotone"
                dataKey="aiPct"
                name="Solar Sentinel AI (%)"
                stroke="#FF7518"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="stepAfter"
                dataKey="persPct"
                name="Persistence Baseline (%)"
                stroke="#37BFFF"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
                isAnimationActive={false}
              />
              <Scatter dataKey="actualEventPct" name="Observed M/X Window" fill="#F43F5E" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 31-Day Daily Activity Chart */}
      <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
            31-Day Historical Flare Frequency by Classification
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Daily flare counts stacked by B, C, M, and X-class eruptions across the observed window
          </p>
        </div>

        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={evaluation.dailyActivity} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                stroke="#64748B"
                tick={{ fontSize: 11 }}
                tickFormatter={(v: string) => v.slice(5)}
                minTickGap={20}
              />
              <YAxis stroke="#64748B" tick={{ fontSize: 11 }} width={36} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const d = payload[0].payload;
                  return (
                    <div className="bg-[#03040A] border border-slate-700 rounded-lg p-2.5 text-xs font-mono space-y-1 text-slate-100">
                      <div className="text-slate-200">{d.date}</div>
                      <div className="text-rose-400">X-Class: {d.xCount}</div>
                      <div className="text-[#FF7518]">M-Class: {d.mCount}</div>
                      <div className="text-[#FFC857]">C-Class: {d.cCount}</div>
                      <div className="text-slate-400">B-Class: {d.bCount}</div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey="bCount" stackId="a" name="B-Class" fill="#475569" isAnimationActive={false} />
              <Bar dataKey="cCount" stackId="a" name="C-Class" fill="#FFC857" isAnimationActive={false} />
              <Bar dataKey="mCount" stackId="a" name="M-Class" fill="#FF7518" isAnimationActive={false} />
              <Bar dataKey="xCount" stackId="a" name="X-Class" fill="#F43F5E" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
