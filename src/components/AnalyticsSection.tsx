import { useMemo, useState } from 'react';
import { BookmarkPlus, Check, Download, FileJson, Filter, RotateCcw } from 'lucide-react';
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
import type { ModelHistoryEntry, SolarTelemetryResponse } from '../types/solar';

interface AnalyticsSectionProps {
  data: SolarTelemetryResponse | null;
  modelHistory?: ModelHistoryEntry[];
  onRequireSignIn: () => void;
}

type ProbFilterMode = 'ALL' | 'LOW' | 'ELEVATED' | 'HIGH';
type ModelViewMode = 'holdout' | 'live_log';

export function AnalyticsSection({
  data,
  modelHistory = [],
  onRequireSignIn,
}: AnalyticsSectionProps) {
  const { user } = useAuth();
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [snapshotSavedMsg, setSnapshotSavedMsg] = useState<string | null>(null);

  // Prediction Accuracy Observatory interactive filters
  const [modelViewMode, setModelViewMode] = useState<ModelViewMode>('holdout');
  const [probFilter, setProbFilter] = useState<ProbFilterMode>('ALL');
  const [startFilter, setStartFilter] = useState('');
  const [endFilter, setEndFilter] = useState('');
  const [historyPage, setHistoryPage] = useState(1);

  const evaluation = data?.evaluation;
  const prediction = data?.prediction;
  const currentFlux = data?.currentFlux;

  const filteredBacktest = useMemo(() => {
    const raw = evaluation?.backtestTimeline ?? [];
    return raw.filter((pt) => {
      const dateStr = pt.timestamp.slice(0, 10);
      if (startFilter && dateStr < startFilter) return false;
      if (endFilter && dateStr > endFilter) return false;
      const pct = pt.aiProbability * 100;
      if (probFilter === 'LOW' && pct >= 15) return false;
      if (probFilter === 'ELEVATED' && pct < 35) return false;
      if (probFilter === 'HIGH' && pct < 50) return false;
      return true;
    });
  }, [evaluation?.backtestTimeline, startFilter, endFilter, probFilter]);

  const filteredStats = useMemo(() => {
    const n = filteredBacktest.length;
    if (n === 0 || !evaluation) return null;
    const threshold = evaluation.aiMetrics.threshold;
    let brierAi = 0;
    let brierLogReg = 0;
    let hasLogReg = false;
    let brierPers = 0;
    let positives = 0;
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    for (const pt of filteredBacktest) {
      const y = pt.actualMPlusNext24h;
      positives += y;
      brierAi += Math.pow(pt.aiProbability - y, 2);
      if (typeof pt.logRegProbability === 'number') {
        brierLogReg += Math.pow(pt.logRegProbability - y, 2);
        hasLogReg = true;
      }
      brierPers += Math.pow(pt.persistenceProbability - y, 2);
      const predPos = pt.aiProbability >= threshold;
      if (predPos && y === 1) tp++;
      else if (predPos && y === 0) fp++;
      else if (!predPos && y === 0) tn++;
      else fn++;
    }
    const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
    const tpr = tp + fn > 0 ? tp / (tp + fn) : 0;
    return {
      count: n,
      positiveRate: positives / n,
      brierAi: brierAi / n,
      brierLogReg: hasLogReg ? brierLogReg / n : null,
      brierPers: brierPers / n,
      tss: tpr - fpr,
      tp,
      fp,
      tn,
      fn,
    };
  }, [filteredBacktest, evaluation]);

  if (!data || !evaluation || !prediction || !currentFlux) return null;

  const aiM = evaluation.aiMetrics;
  const logRegM = evaluation.logRegMetrics;
  const persM = evaluation.persistenceMetrics;

  const calibrationChartData = evaluation.calibrationBins.map((bin) => ({
    ...bin,
    predictedPct: Number((bin.meanPredicted * 100).toFixed(1)),
    logRegPct:
      bin.logRegMeanPredicted !== undefined
        ? Number((bin.logRegMeanPredicted * 100).toFixed(1))
        : undefined,
    observedPct: Number((bin.observedFrequency * 100).toFixed(1)),
    idealPct: Number((bin.binMidpoint * 100).toFixed(1)),
  }));

  const backtestChartData = filteredBacktest.map((pt) => ({
    label: `${pt.timestamp.slice(5, 10)} ${pt.timestamp.slice(11, 16)}`,
    aiPct: Number((pt.aiProbability * 100).toFixed(1)),
    logRegPct:
      pt.logRegProbability !== undefined
        ? Number((pt.logRegProbability * 100).toFixed(1))
        : undefined,
    persPct: Number((pt.persistenceProbability * 100).toFixed(1)),
    actualEventPct: pt.actualMPlusNext24h === 1 ? 96 : null,
    actualMPlusNext24h: pt.actualMPlusNext24h,
    cCountPast24h: pt.cCountPast24h,
  }));

  const PAGE_SIZE = 10;
  const activeHistoryRows = modelViewMode === 'holdout' ? [...filteredBacktest].reverse() : modelHistory;
  const totalPages = Math.max(1, Math.ceil(activeHistoryRows.length / PAGE_SIZE));
  const safePage = Math.min(historyPage, totalPages);
  const pagedRows = activeHistoryRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      currentFlux,
      prediction,
      evaluation,
      filteredEvaluation: filteredStats,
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

  const resetFilters = () => {
    setStartFilter('');
    setEndFilter('');
    setProbFilter('ALL');
    setModelViewMode('holdout');
    setHistoryPage(1);
  };

  return (
    <section id="analytics" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-200 dark:border-slate-800/80 pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
            Prediction Accuracy Observatory · Out-of-Time Verification
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-[#ECF4F6] tracking-tight">
            Model Performance &amp; Historical Analytics
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Strict chronological evaluation ({evaluation.trainSamples.toLocaleString()} train /{' '}
            {evaluation.splits
              ? `${evaluation.splits.embargoHours}h embargo / ${evaluation.splits.validationSamples.toLocaleString()} validation / ${evaluation.splits.embargoHours}h embargo / `
              : '24h embargo / '}
            {evaluation.testSamples.toLocaleString()} untouched holdout test windows) on multi-year NOAA NGDC GOES data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/api/solar/report.csv"
            download
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-teal-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Download CSV Report
          </a>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-sky-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
            Download JSON
          </button>
          <button
            type="button"
            onClick={handleSaveSnapshot}
            disabled={savingSnapshot}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#14B8A6] to-[#2DD4BF] text-[#041014] text-xs font-semibold hover:brightness-105 disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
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

      {/* Observatory Interactive Filter Bar */}
      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-mono text-sky-500 dark:text-sky-400">
            <Filter className="w-3.5 h-3.5" />
            <span>OBSERVATORY FILTER CONTROLS</span>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-teal-600 dark:text-teal-400 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              Model / Stream View
            </label>
            <select
              value={modelViewMode}
              onChange={(e) => {
                setModelViewMode(e.target.value as ModelViewMode);
                setHistoryPage(1);
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 font-mono"
            >
              <option value="holdout">
                {evaluation.modelVersion ?? 'solar-sentinel-gbdt-v2.0'} (Holdout Backtest)
              </option>
              <option value="live_log">
                Live Inference Run Log ({modelHistory.length} runs)
              </option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              Probability Range Filter
            </label>
            <select
              value={probFilter}
              onChange={(e) => {
                setProbFilter(e.target.value as ProbFilterMode);
                setHistoryPage(1);
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 font-mono"
            >
              <option value="ALL">All Probabilities (0–100%)</option>
              <option value="LOW">Low (&lt;15%)</option>
              <option value="ELEVATED">Elevated (&ge;35%)</option>
              <option value="HIGH">High (&ge;50%)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              From Date (Holdout Window)
            </label>
            <input
              type="date"
              value={startFilter}
              onChange={(e) => {
                setStartFilter(e.target.value);
                setHistoryPage(1);
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              To Date (Holdout Window)
            </label>
            <input
              type="date"
              value={endFilter}
              onChange={(e) => {
                setEndFilter(e.target.value);
                setHistoryPage(1);
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 font-mono"
            />
          </div>
        </div>

        {filteredStats && (startFilter || endFilter || probFilter !== 'ALL') && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
            <span>Filtered Windows: <strong>{filteredStats.count}</strong></span>
            <span>M+ Positive Rate: <strong>{(filteredStats.positiveRate * 100).toFixed(1)}%</strong></span>
            <span>Subset GBDT Brier: <strong className="text-teal-600 dark:text-teal-400">{filteredStats.brierAi.toFixed(4)}</strong></span>
            {filteredStats.brierLogReg !== null && (
              <span>Subset LogReg Brier: <strong className="text-violet-500 dark:text-violet-400">{filteredStats.brierLogReg.toFixed(4)}</strong></span>
            )}
            <span>Subset Persistence: <strong>{filteredStats.brierPers.toFixed(4)}</strong></span>
            <span>Subset TSS: <strong className="text-sky-500 dark:text-sky-400">{filteredStats.tss.toFixed(3)}</strong></span>
          </div>
        )}
      </div>

      {/* 3-Model Verification Comparison Table + Calibration Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
              3-Model Scientific Benchmark (Untouched Holdout Test Split)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identical test window: {evaluation.testSamples.toLocaleString()} hourly samples · M/X event rate:{' '}
              {(evaluation.testPositiveRate * 100).toFixed(1)}%
            </p>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Verification Metric</th>
                  <th className="py-2.5 px-3 font-medium text-right text-teal-700 dark:text-teal-400">
                    GBDT
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right text-violet-600 dark:text-violet-400">
                    Balanced LogReg
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">Persistence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    Brier Score (lower is better)
                  </td>
                  <td className="py-2.5 px-3 text-right text-teal-700 dark:text-teal-400 font-semibold">
                    {aiM.brierScore.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-violet-600 dark:text-violet-400 font-semibold">
                    {logRegM ? logRegM.brierScore.toFixed(4) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.brierScore.toFixed(4)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    Brier Skill Score (vs Persistence)
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                    {aiM.brierSkillScore !== undefined
                      ? `${aiM.brierSkillScore >= 0 ? '+' : ''}${(aiM.brierSkillScore * 100).toFixed(1)}%`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                    {logRegM?.brierSkillScore !== undefined
                      ? `${logRegM.brierSkillScore >= 0 ? '+' : ''}${(logRegM.brierSkillScore * 100).toFixed(1)}%`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                    0.0% (Ref)
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    Expected Calibration Error (ECE ↓)
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {aiM.ece !== undefined ? aiM.ece.toFixed(4) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-violet-600 dark:text-violet-400">
                    {logRegM?.ece !== undefined ? logRegM.ece.toFixed(4) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.ece !== undefined ? persM.ece.toFixed(4) : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    True Skill Statistic (TSS = TPR - FPR)
                  </td>
                  <td className="py-2.5 px-3 text-right text-teal-700 dark:text-teal-400 font-semibold">
                    {aiM.tss.toFixed(3)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-violet-600 dark:text-violet-400 font-semibold">
                    {logRegM ? logRegM.tss.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.tss.toFixed(3)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    ROC-AUC / PR-AUC
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {aiM.rocAuc.toFixed(3)} / {aiM.prAuc !== undefined ? aiM.prAuc.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {logRegM
                      ? `${logRegM.rocAuc.toFixed(3)} / ${logRegM.prAuc !== undefined ? logRegM.prAuc.toFixed(3) : '—'}`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {persM.rocAuc.toFixed(3)} / {persM.prAuc !== undefined ? persM.prAuc.toFixed(3) : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans text-slate-800 dark:text-slate-200">
                    Precision / Recall / FAR (τ)
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {(aiM.precision * 100).toFixed(0)}% / {(aiM.recall * 100).toFixed(0)}% /{' '}
                    {aiM.falseAlarmRate !== undefined ? `${(aiM.falseAlarmRate * 100).toFixed(0)}%` : '—'}
                    <span className="text-slate-400 ml-1">({(aiM.threshold * 100).toFixed(0)}%)</span>
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                    {logRegM ? (
                      <>
                        {(logRegM.precision * 100).toFixed(0)}% / {(logRegM.recall * 100).toFixed(0)}% /{' '}
                        {logRegM.falseAlarmRate !== undefined ? `${(logRegM.falseAlarmRate * 100).toFixed(0)}%` : '—'}
                        <span className="text-slate-400 ml-1">({(logRegM.threshold * 100).toFixed(0)}%)</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                    {(persM.precision * 100).toFixed(0)}% / {(persM.recall * 100).toFixed(0)}% /{' '}
                    {persM.falseAlarmRate !== undefined ? `${(persM.falseAlarmRate * 100).toFixed(0)}%` : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {evaluation.splits && evaluation.validationMetrics && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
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
                <div className="text-teal-700 dark:text-teal-400 mt-0.5">
                  {evaluation.splits.testPeriod[0].slice(0, 10)} → {evaluation.splits.testPeriod[1].slice(0, 10)}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs font-mono">
            <div className="bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
              <div className="text-teal-700 dark:text-teal-400 font-sans font-semibold">
                GBDT Holdout Matrix
              </div>
              <div className="text-slate-700 dark:text-slate-300 tabular-nums">
                TP: {aiM.confusionMatrix.tp} · FP: {aiM.confusionMatrix.fp}
              </div>
              <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                FN: {aiM.confusionMatrix.fn} · TN: {aiM.confusionMatrix.tn}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
              <div className="text-violet-600 dark:text-violet-400 font-sans font-semibold">
                Balanced LogReg Matrix
              </div>
              {logRegM ? (
                <>
                  <div className="text-slate-700 dark:text-slate-300 tabular-nums">
                    TP: {logRegM.confusionMatrix.tp} · FP: {logRegM.confusionMatrix.fp}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                    FN: {logRegM.confusionMatrix.fn} · TN: {logRegM.confusionMatrix.tn}
                  </div>
                </>
              ) : (
                <div className="text-slate-400 font-sans">Unavailable</div>
              )}
            </div>
            <div className="bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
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

        <div className="lg:col-span-5 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
              Probability Calibration Curve
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Observed M+ frequency vs Platt-calibrated GBDT &amp; Balanced LogReg bins (ideal = diagonal)
            </p>
          </div>

          <div className="h-[290px] w-full">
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
                      <div className="bg-[#05080B] border border-slate-700 rounded-lg p-2.5 text-xs font-mono space-y-1 text-slate-100">
                        <div className="text-slate-200">Bin {b.binLabel} (n={b.count})</div>
                        <div className="text-teal-300">GBDT Predicted: {b.predictedPct}%</div>
                        {b.logRegPct !== undefined && (
                          <div className="text-violet-400">LogReg Predicted: {b.logRegPct}%</div>
                        )}
                        <div className="text-sky-500 dark:text-sky-400">Observed M+ Freq: {b.observedPct}%</div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="idealPct"
                  name="Ideal Diagonal"
                  stroke="#64748B"
                  strokeDasharray="5 5"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="observedPct"
                  name="Observed M+ Freq (%)"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  dot={{ r: 4, fill: '#38BDF8' }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedPct"
                  name="GBDT (%)"
                  stroke="#14B8A6"
                  strokeWidth={2}
                  dot={{ r: 4, fill: '#14B8A6' }}
                  isAnimationActive={false}
                />
                {logRegM && (
                  <Line
                    type="monotone"
                    dataKey="logRegPct"
                    name="Balanced LogReg (%)"
                    stroke="#A78BFA"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#A78BFA' }}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
          {evaluation.logRegAlgorithm && (
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-3">
              Linear Comparator: {evaluation.logRegAlgorithm}
            </div>
          )}
        </div>
      </div>

      {/* Actual vs Predicted Holdout Timeline */}
      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
            Actual vs Predicted Holdout Timeline ({backtestChartData.length} Filtered Windows)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            GBDT and Balanced Logistic Regression 24h probabilities vs persistence baseline; crimson markers indicate windows where an M+ flare occurred within 24h
          </p>
        </div>

        <div className="h-[300px] w-full">
          {backtestChartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
              No holdout windows match your current date/probability filters.
            </div>
          ) : (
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
                      <div className="bg-[#05080B] border border-slate-700 rounded-lg p-3 text-xs font-mono space-y-1 text-slate-100">
                        <div className="text-slate-200">{pt.label} UTC</div>
                        <div className="text-teal-300">GBDT Probability: {pt.aiPct}%</div>
                        {pt.logRegPct !== undefined && (
                          <div className="text-violet-400">Balanced LogReg: {pt.logRegPct}%</div>
                        )}
                        <div className="text-sky-500 dark:text-sky-400">Persistence: {pt.persPct}%</div>
                        <div className={pt.actualMPlusNext24h ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
                          Actual M+ in next 24h: {pt.actualMPlusNext24h ? 'YES' : 'No'}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <ReferenceLine y={aiM.threshold * 100} stroke="#14B8A6" strokeDasharray="3 3" strokeOpacity={0.5} />
                <Line
                  type="monotone"
                  dataKey="aiPct"
                  name="Solar Sentinel GBDT (%)"
                  stroke="#14B8A6"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                {logRegM && (
                  <Line
                    type="monotone"
                    dataKey="logRegPct"
                    name="Balanced LogReg (%)"
                    stroke="#A78BFA"
                    strokeWidth={1.75}
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
                <Line
                  type="stepAfter"
                  dataKey="persPct"
                  name="Persistence Baseline (%)"
                  stroke="#38BDF8"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
                <Scatter dataKey="actualEventPct" name="Observed M/X Window" fill="#F43F5E" />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Paginated Prediction History Table */}
      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
              {modelViewMode === 'holdout'
                ? `Holdout Prediction Verification Log (${activeHistoryRows.length} windows)`
                : `Live Model Inference Log (${activeHistoryRows.length} runs)`}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {modelViewMode === 'holdout'
                ? 'Window-by-window comparison against Persistence and realized next-24h outcome'
                : 'Recent scored live NOAA windows recorded by the trained GBDT scheduler'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span>
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setHistoryPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          {modelViewMode === 'holdout' ? (
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Window UTC</th>
                  <th className="py-2.5 px-3 text-right">GBDT Prob</th>
                  <th className="py-2.5 px-3 text-right">LogReg Prob</th>
                  <th className="py-2.5 px-3 text-right">Persistence</th>
                  <th className="py-2.5 px-3 text-right">Past 24h C / M</th>
                  <th className="py-2.5 px-3 text-right">Actual M+ (24h)</th>
                  <th className="py-2.5 px-3 text-right">GBDT Brier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {pagedRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-400 font-sans">
                      No prediction windows match the selected filter criteria.
                    </td>
                  </tr>
                ) : (
                  (pagedRows as typeof filteredBacktest).map((pt) => {
                    const errSq = Math.pow(pt.aiProbability - pt.actualMPlusNext24h, 2);
                    return (
                      <tr key={pt.timestamp}>
                        <td className="py-2 px-3">{pt.timestamp.slice(0, 16).replace('T', ' ')}</td>
                        <td className="py-2 px-3 text-right text-teal-700 dark:text-teal-400 font-semibold">
                          {(pt.aiProbability * 100).toFixed(1)}%
                        </td>
                        <td className="py-2 px-3 text-right text-violet-600 dark:text-violet-400">
                          {pt.logRegProbability !== undefined
                            ? `${(pt.logRegProbability * 100).toFixed(1)}%`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-sky-500 dark:text-sky-400">
                          {(pt.persistenceProbability * 100).toFixed(1)}%
                        </td>
                        <td className="py-2 px-3 text-right">
                          {pt.cCountPast24h} / {pt.mCountPast24h}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {pt.actualMPlusNext24h === 1 ? (
                            <span className="text-rose-400 font-semibold">YES (M+)</span>
                          ) : (
                            <span className="text-slate-400">Quiet</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">{errSq.toFixed(4)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Generated UTC</th>
                  <th className="py-2.5 px-3">Model</th>
                  <th className="py-2.5 px-3 text-right">GBDT 24h</th>
                  <th className="py-2.5 px-3 text-right">LogReg 24h</th>
                  <th className="py-2.5 px-3 text-right">Baseline</th>
                  <th className="py-2.5 px-3">Risk</th>
                  <th className="py-2.5 px-3">Input Quality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {(pagedRows as ModelHistoryEntry[]).map((row) => (
                  <tr key={row.predictionTimestamp}>
                    <td className="py-2 px-3">
                      {row.predictionGeneratedAt.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="py-2 px-3 text-slate-400">{row.modelVersion}</td>
                    <td className="py-2 px-3 text-right text-teal-300 font-semibold">
                      {(row.probabilityMPlus24h * 100).toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right text-violet-600 dark:text-violet-400">
                      {row.logRegProbability24h !== undefined
                        ? `${(row.logRegProbability24h * 100).toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-sky-500 dark:text-sky-400">
                      {(row.persistenceBaseline24h * 100).toFixed(1)}%
                    </td>
                    <td className="py-2 px-3">{row.riskCategory}</td>
                    <td className="py-2 px-3">{row.dataQualityStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 31-Day Daily Activity Chart */}
      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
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
                    <div className="bg-[#05080B] border border-slate-700 rounded-lg p-2.5 text-xs font-mono space-y-1 text-slate-100">
                      <div className="text-slate-200">{d.date}</div>
                      <div className="text-rose-400">X-Class: {d.xCount}</div>
                      <div className="text-teal-600 dark:text-teal-400">M-Class: {d.mCount}</div>
                      <div className="text-teal-300">C-Class: {d.cCount}</div>
                      <div className="text-slate-400">B-Class: {d.bCount}</div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey="bCount" stackId="a" name="B-Class" fill="#475569" isAnimationActive={false} />
              <Bar dataKey="cCount" stackId="a" name="C-Class" fill="#2DD4BF" isAnimationActive={false} />
              <Bar dataKey="mCount" stackId="a" name="M-Class" fill="#F97316" isAnimationActive={false} />
              <Bar dataKey="xCount" stackId="a" name="X-Class" fill="#F43F5E" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
