import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Lock,
  RefreshCw,
  Server,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchOfficialArchivesForAdmin,
  syncOfficialArchivesToFirestore,
} from '../lib/firestoreStore';
import { AuthPanel } from './AuthPanel';
import type {
  ModelEvaluationArchiveDoc,
  ModelHealthResponse,
  ModelHistoryEntry,
  OfficialPredictionArchiveDoc,
  SolarEventArchiveDoc,
  SolarObservationArchiveDoc,
  SolarTelemetryResponse,
  SystemStatusArchiveDoc,
} from '../types/solar';

interface AdminMonitorSectionProps {
  telemetry: SolarTelemetryResponse | null;
  modelHealth: ModelHealthResponse | null;
  modelHistory: ModelHistoryEntry[];
}

export function AdminMonitorSection({
  telemetry,
  modelHealth,
  modelHistory,
}: AdminMonitorSectionProps) {
  const { user, isAdmin } = useAuth();
  const [loadingArchives, setLoadingArchives] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const [observations, setObservations] = useState<SolarObservationArchiveDoc[]>([]);
  const [events, setEvents] = useState<SolarEventArchiveDoc[]>([]);
  const [predictions, setPredictions] = useState<OfficialPredictionArchiveDoc[]>([]);
  const [evaluations, setEvaluations] = useState<ModelEvaluationArchiveDoc[]>([]);
  const [systemStatuses, setSystemStatuses] = useState<SystemStatusArchiveDoc[]>([]);

  const loadArchives = useCallback(async () => {
    if (!user || !user.emailVerified || !isAdmin) return;
    setLoadingArchives(true);
    setArchiveError(null);
    try {
      const res = await fetchOfficialArchivesForAdmin();
      setObservations(res.observations);
      setEvents(res.events);
      setPredictions(res.predictions);
      setEvaluations(res.evaluations);
      setSystemStatuses(res.systemStatuses);
    } catch (err) {
      setArchiveError(
        err instanceof Error ? err.message : 'Unable to query official Firestore archives.'
      );
    } finally {
      setLoadingArchives(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    void loadArchives();
  }, [loadArchives]);

  if (!user || !user.emailVerified) {
    return (
      <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-10">
        <AuthPanel
          title="Administrator Sign-In Required"
          subtitle="Sign in with a verified administrator account to inspect ingestion pipelines, system health telemetry, and official Cloud Firestore archives."
        />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-10">
        <div className="bg-white dark:bg-[#0B1026] border border-rose-300 dark:border-rose-800/70 rounded-xl p-8 space-y-4">
          <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
            <Lock className="w-6 h-6" />
            <h2 className="font-display text-xl font-semibold">
              Administrator Clearance Required
            </h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Your verified session (<span className="font-mono">{user.email}</span>) does not hold
            administrator authorization in the <span className="font-mono">admins</span> roster.
            Cloud Firestore security rules deny non-admin access to{' '}
            <span className="font-mono">system_status</span> and prevent unauthorized writes to
            official <span className="font-mono">solar_observations</span>,{' '}
            <span className="font-mono">solar_events</span>,{' '}
            <span className="font-mono">predictions</span>, and{' '}
            <span className="font-mono">model_evaluations</span> collections.
          </p>
        </div>
      </div>
    );
  }

  const handleSyncNow = async () => {
    if (!telemetry) return;
    setSyncing(true);
    setSyncMessage(null);
    setArchiveError(null);
    try {
      const result = await syncOfficialArchivesToFirestore(user.uid, telemetry, modelHealth);
      setSyncMessage(
        `Synced archive records (obs: ${result.observationId}, pred: ${result.predictionId}, new M/X flares: ${result.eventsArchived}).`
      );
      await loadArchives();
    } catch (err) {
      setArchiveError(
        err instanceof Error ? err.message : 'Failed to synchronize official Firestore archives.'
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
            Restricted RBAC Console · Verified Admin ({user.email})
          </p>
          <h2 className="font-display text-2xl font-semibold">
            System Activity, Ingestion &amp; Official Archive Monitor
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Audit NOAA/NASA ingestion status, GBDT inference health, and persist validated telemetry
            into official read-only-for-users Firestore collections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadArchives}
            disabled={loadingArchives}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1026] text-xs font-semibold hover:border-[#37BFFF] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingArchives ? 'animate-spin' : ''}`} />
            Refresh Archives
          </button>
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={syncing || !telemetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#FF7518] to-[#FFC857] text-[#03040A] text-xs font-semibold hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            {syncing ? 'Archiving to Firestore...' : 'Sync Official Archives Now'}
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/60 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {archiveError && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{archiveError}</span>
        </div>
      )}

      {/* Live Pipeline Health Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>NOAA GOES Flux Feed</span>
            <Activity className="w-4 h-4 text-[#FF7518]" />
          </div>
          <div className="font-mono text-lg font-semibold uppercase">
            {telemetry?.sources.noaaFlux.status ?? '—'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Records: {telemetry?.sources.noaaFlux.recordCount ?? 0} · Age:{' '}
            {telemetry?.cacheAgeSeconds ?? 0}s
          </div>
        </div>

        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>NASA DONKI Archive</span>
            <Server className="w-4 h-4 text-[#37BFFF]" />
          </div>
          <div className="font-mono text-lg font-semibold uppercase">
            {telemetry?.sources.nasaDonki.status ?? '—'}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Flare records: {telemetry?.sources.nasaDonki.recordCount ?? 0}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>GBDT Prediction Engine</span>
            <Cpu className="w-4 h-4 text-[#FFC857]" />
          </div>
          <div className="font-mono text-lg font-semibold uppercase">
            {modelHealth?.status ?? 'ready'}
          </div>
          <div className="text-[11px] font-mono text-slate-400 truncate">
            {modelHealth?.modelVersion ?? telemetry?.prediction.modelVersion ?? 'solar-sentinel-gbdt-v2.0'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Firestore Archive Counts</span>
            <Database className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-lg font-semibold tabular-nums">
            {observations.length} obs / {predictions.length} pred
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {events.length} flares · {evaluations.length} evals · {modelHistory.length} in-mem runs
          </div>
        </div>
      </div>

      {/* System Status & Model Evaluations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold">
            Firestore System Status Heartbeats ({systemStatuses.length})
          </h3>
          {systemStatuses.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              No heartbeats persisted yet. Click &ldquo;Sync Official Archives Now&rdquo; to record
              a system health heartbeat.
            </p>
          ) : (
            <div className="space-y-2.5">
              {systemStatuses.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-[#FFC857]">{s.serviceName}</span>
                    <span className="text-emerald-400">
                      NOAA:{s.noaaStatus} · NASA:{s.nasaStatus} · ML:{s.mlModelStatus}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                    Model: {s.modelVersion} · Records: {s.ingestionRecordCount}
                  </div>
                  {s.note && <p className="text-slate-600 dark:text-slate-300">{s.note}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold">
            Archived Model Evaluation Reports ({evaluations.length})
          </h3>
          {evaluations.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              No evaluation reports archived yet. Run sync to store the holdout test benchmark.
            </p>
          ) : (
            <div className="space-y-2.5">
              {evaluations.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-[#FF7518]">{ev.modelVersion}</span>
                    <span>
                      Brier {ev.brierScore.toFixed(4)} · BSS {(ev.brierSkillScore * 100).toFixed(1)}% ·
                      TSS {ev.tss.toFixed(3)}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    ROC-AUC {ev.rocAuc.toFixed(3)} vs Persistence Brier{' '}
                    {ev.persistenceBrierScore.toFixed(4)}
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{ev.calibrationSummary}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Persisted Official Predictions & Observations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold">
            Archived Official Predictions ({predictions.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-3">Timestamp UTC</th>
                  <th className="py-2 px-3 text-right">P(M+ 24h)</th>
                  <th className="py-2 px-3 text-right">Baseline</th>
                  <th className="py-2 px-3">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {predictions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400 font-sans">
                      No archived predictions in Firestore yet.
                    </td>
                  </tr>
                ) : (
                  predictions.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3">{p.predictionTimestamp.slice(0, 16).replace('T', ' ')}</td>
                      <td className="py-2 px-3 text-right text-[#FFC857]">
                        {(p.probabilityMPlus24h * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 px-3 text-right text-[#37BFFF]">
                        {(p.persistenceBaseline24h * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 px-3">{p.riskCategory}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold">
            Archived Solar Observations ({observations.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-3">Time UTC</th>
                  <th className="py-2 px-3">Sat</th>
                  <th className="py-2 px-3">Class</th>
                  <th className="py-2 px-3 text-right">Long Flux</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {observations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400 font-sans">
                      No archived observations in Firestore yet.
                    </td>
                  </tr>
                ) : (
                  observations.map((o) => (
                    <tr key={o.id}>
                      <td className="py-2 px-3">{o.observationTimestamp.slice(0, 16).replace('T', ' ')}</td>
                      <td className="py-2 px-3">{o.satellite}</td>
                      <td className="py-2 px-3 text-[#FF7518] font-semibold">{o.flareClass}</td>
                      <td className="py-2 px-3 text-right">{o.longChannelFluxWm2.toExponential(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
