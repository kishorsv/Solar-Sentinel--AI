import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  WifiOff,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  NasaFlaresApiResponse,
  NoaaXrayApiResponse,
  SolarTelemetryResponse,
} from '../types/solar';

interface LiveMonitoringSectionProps {
  data: SolarTelemetryResponse | null;
  xrayData?: NoaaXrayApiResponse | null;
  flaresData?: NasaFlaresApiResponse | null;
  flaresLoading?: boolean;
  flaresError?: string | null;
  flareDateRange?: { startDate: string; endDate: string };
  onChangeFlareDateRange?: (range: { startDate: string; endDate: string }) => void;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  autoRefreshSec: number;
  onChangeAutoRefresh: (sec: number) => void;
  onManualRefresh: () => void;
}

function formatShortUtc(iso: string, includeDate = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (!includeDate) return `${hh}:${mm}`;
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${mo}/${da} ${hh}:${mm}`;
}

function flareClassTone(letter: string): string {
  if (letter === 'X') return 'text-rose-600 dark:text-rose-400 font-semibold';
  if (letter === 'M') return 'text-orange-600 dark:text-orange-400 font-semibold';
  if (letter === 'C') return 'text-amber-600 dark:text-amber-400';
  return 'text-slate-600 dark:text-slate-300';
}

export function LiveMonitoringSection({
  data,
  xrayData,
  flaresData,
  flaresLoading = false,
  flaresError = null,
  flareDateRange,
  onChangeFlareDateRange,
  loading,
  refreshing,
  error,
  autoRefreshSec,
  onChangeAutoRefresh,
  onManualRefresh,
}: LiveMonitoringSectionProps) {
  const [fluxWindow, setFluxWindow] = useState<'24h' | '7d'>('24h');
  const [flareFilter, setFlareFilter] = useState<'ALL' | 'C+' | 'M+' | 'X'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Prefer live 1-day NOAA GOES endpoint (/api/solar/xray) for 24h series
  const chartSeries = useMemo(() => {
    if (fluxWindow === '24h' && xrayData && xrayData.series.length > 0) {
      return xrayData.series.map((pt) => ({
        timeTag: pt.timestamp,
        longFlux: pt.longChannelFluxWm2,
        shortFlux: pt.shortChannelFluxWm2,
        hardnessRatio: pt.hardnessRatio,
        flareClass: pt.flareClass,
        label: formatShortUtc(pt.timestamp, false),
      }));
    }
    const raw = fluxWindow === '24h' ? data?.fluxSeries24h ?? [] : data?.fluxSeries7d ?? [];
    return raw.map((pt) => ({
      timeTag: pt.timeTag,
      longFlux: pt.longFlux,
      shortFlux: pt.shortFlux,
      hardnessRatio: pt.hardnessRatio,
      flareClass: pt.flareClass,
      label: formatShortUtc(pt.timeTag, fluxWindow === '7d'),
    }));
  }, [data, xrayData, fluxWindow]);

  // Unified flare records: prefer NASA DONKI live records, fallback transparently to attributed supplemental/NOAA records
  const activeFlareRecords = useMemo(() => {
    if (flaresData) {
      if (flaresData.events.length > 0) return flaresData.events;
      if (flaresData.status === 'live') return flaresData.events; // legitimately empty NASA date window
      return flaresData.supplementalNoaaEvents;
    }
    return (data?.recentFlares ?? []).map((f) => ({
      id: f.id,
      source: f.source,
      beginTime: f.beginTime,
      peakTime: f.maxTime,
      endTime: f.endTime,
      classType: f.flareClass,
      classLetter: f.classLetter,
      magnitude: f.classMagnitude,
      peakFluxWm2: f.peakFluxWm2,
      sourceLocation: f.location || null,
      activeRegionNum: f.region,
      link: null,
    }));
  }, [flaresData, data]);

  const mClassCount = useMemo(() => {
    if (flaresData) return flaresData.counts.mClassCount;
    return activeFlareRecords.filter((f) => f.classLetter === 'M').length;
  }, [flaresData, activeFlareRecords]);

  const xClassCount = useMemo(() => {
    if (flaresData) return flaresData.counts.xClassCount;
    return activeFlareRecords.filter((f) => f.classLetter === 'X').length;
  }, [flaresData, activeFlareRecords]);

  const filteredFlares = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeFlareRecords
      .filter((f) => {
        if (flareFilter === 'X' && f.classLetter !== 'X') return false;
        if (flareFilter === 'M+' && f.classLetter !== 'M' && f.classLetter !== 'X') return false;
        if (
          flareFilter === 'C+' &&
          f.classLetter !== 'C' &&
          f.classLetter !== 'M' &&
          f.classLetter !== 'X'
        ) {
          return false;
        }
        if (!q) return true;
        return (
          f.classType.toLowerCase().includes(q) ||
          f.source.toLowerCase().includes(q) ||
          (f.activeRegionNum ? String(f.activeRegionNum).includes(q) : false) ||
          (f.sourceLocation ? f.sourceLocation.toLowerCase().includes(q) : false)
        );
      })
      .slice(0, 75);
  }, [activeFlareRecords, flareFilter, searchQuery]);

  const latestObs = xrayData?.latestObservation;
  const displaySatellite = latestObs?.satellite ?? data?.currentFlux.satellite ?? null;
  const displayLongFlux = latestObs?.longChannelFluxWm2 ?? data?.currentFlux.longFluxWm2 ?? null;
  const displayShortFlux = latestObs?.shortChannelFluxWm2 ?? data?.currentFlux.shortFluxWm2 ?? null;
  const displayObsTime = latestObs?.timestamp ?? data?.currentFlux.timeTag ?? null;
  const displayClass = latestObs?.flareClass ?? data?.currentFlux.flareClass ?? 'Unknown';
  const displayHardness = latestObs?.hardnessRatio ?? data?.currentFlux.hardnessRatio ?? null;
  const syncTime = xrayData?.lastSynchronizedAt ?? data?.fetchedAt ?? null;

  const isCachedOrStale =
    Boolean(xrayData?.cached) || Boolean(xrayData?.observationIsStale) || Boolean(data?.isStale);

  const sourcesList = useMemo(() => {
    const list = [];
    if (xrayData) {
      list.push({
        name: xrayData.source.name,
        status: xrayData.status,
        detail: `${xrayData.validation.validRecords.toLocaleString()} valid / ${xrayData.validation.rejectedRecords} rejected · Sat GOES-${displaySatellite ?? '?'}`,
      });
    } else if (data) {
      list.push(data.sources.noaaFlux);
    }

    if (flaresData) {
      list.push({
        name: flaresData.source.name,
        status: flaresData.status === 'live' ? 'live' : flaresData.status === 'cached' ? 'cached' : 'unavailable',
        detail:
          flaresData.status === 'live'
            ? `${flaresData.events.length} NASA DONKI events (${flaresData.query.startDate} to ${flaresData.query.endDate})`
            : flaresData.error || 'NASA DONKI unavailable',
      });
    } else if (data) {
      list.push(data.sources.nasaDonki);
    }

    if (data) {
      list.push(data.sources.noaaFlares);
      list.push(data.sources.noaaRegions);
    }
    return list;
  }, [xrayData, flaresData, data, displaySatellite]);

  return (
    <section id="live-monitoring" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header + Freshness & Refresh Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-200 dark:border-slate-800/80 pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-teal-600 dark:text-teal-400">
            Observed Space Weather Telemetry
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-[#ECF4F6] tracking-tight">
            NOAA GOES X-Ray Flux &amp; NASA DONKI Monitoring
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Direct 1-minute X-ray observations from{' '}
            <span className="font-mono text-xs">
              GOES-{displaySatellite ?? 'Primary'}
            </span>{' '}
            combined with official flare event records. Observed measurements and historical flare
            logs are displayed verbatim without fabricated values.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-700 dark:text-slate-300 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
            <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <span className="whitespace-nowrap">
              {syncTime ? `Synced UTC ${formatShortUtc(syncTime, true)}` : 'Syncing...'}
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-lg">
            {[
              { label: '60s', val: 60 },
              { label: '5m', val: 300 },
              { label: 'Paused', val: 0 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => onChangeAutoRefresh(opt.val)}
                className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autoRefreshSec === opt.val
                    ? 'bg-teal-500 text-[#041014] font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onManualRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-[#0D1318] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-teal-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing' : 'Refresh Now'}
          </button>
        </div>
      </div>

      {/* Error & Stale/Cached Data States */}
      {(error || flaresError || xrayData?.error) && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/70 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <WifiOff className="w-5 h-5 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                Upstream Telemetry Notice
              </p>
              <p className="text-xs text-rose-700 dark:text-rose-300/90">
                {error || flaresError || xrayData?.error}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onManualRefresh}
            className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      )}

      {isCachedOrStale && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-lg p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <span>
              Cached or stale observation detected — original observation timestamp:{' '}
              <span className="font-mono font-semibold">
                {displayObsTime ? displayObsTime.replace('T', ' ').slice(0, 19) + ' UTC' : 'Unknown'}
              </span>
              {xrayData?.cacheAgeSeconds ? ` (cached ${xrayData.cacheAgeSeconds}s ago)` : ''}.
            </span>
          </div>
          <button
            type="button"
            onClick={onManualRefresh}
            className="text-xs font-semibold text-teal-600 dark:text-teal-400 underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry Now
          </button>
        </div>
      )}

      {/* Upstream Data Provenance Status Grid */}
      {sourcesList.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {sourcesList.map((src) => {
            const isLive = src.status === 'live';
            const isCached = src.status === 'cached';
            return (
              <div
                key={src.name}
                className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-3.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {src.name}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-mono shrink-0 ${
                      isLive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isCached
                          ? 'text-amber-600 dark:text-teal-300'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isLive ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <AlertCircle className="w-3 h-3" />
                    )}
                    {isLive ? 'Live' : isCached ? 'Cached' : 'Fallback'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate" title={src.detail}>
                  {src.detail}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {loading && !data && !xrayData ? (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-slate-200 dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 rounded-lg" />
            ))}
          </div>
          <div className="h-80 bg-slate-200 dark:bg-[#0D1318] border border-slate-300 dark:border-slate-800 rounded-lg" />
        </div>
      ) : (
        <>
          {/* 4-Column Live Observation Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest Long X-Ray Flux (0.1–0.8 nm)
              </p>
              <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#ECF4F6] tabular-nums">
                {displayLongFlux !== null ? displayLongFlux.toExponential(2) : 'N/A'}
                {displayLongFlux !== null && (
                  <span className="text-xs text-slate-400 font-normal ml-1.5">W/m²</span>
                )}
              </p>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Class{' '}
                <span className="text-teal-700 dark:text-teal-400 font-semibold">
                  {displayClass}
                </span>{' '}
                · GOES-{displaySatellite ?? 'N/A'}
              </p>
            </div>

            <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Short Channel (0.05–0.4 nm) &amp; Time
              </p>
              <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#ECF4F6] tabular-nums">
                {displayShortFlux !== null ? displayShortFlux.toExponential(2) : 'N/A'}
                {displayShortFlux !== null && (
                  <span className="text-xs text-slate-400 font-normal ml-1.5">W/m²</span>
                )}
              </p>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                Obs: {displayObsTime ? `${formatShortUtc(displayObsTime, true)} UTC` : 'N/A'} · S/L{' '}
                {displayHardness !== null ? displayHardness.toFixed(3) : 'N/A'}
              </p>
            </div>

            <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                M-Class &amp; X-Class Flare Counts
              </p>
              <div className="flex items-baseline gap-4 font-mono tabular-nums">
                <div>
                  <span className="text-2xl font-bold text-teal-600 dark:text-teal-400">{mClassCount}</span>
                  <span className="text-xs text-slate-400 ml-1">M-Class</span>
                </div>
                <div>
                  <span className="text-2xl font-bold text-rose-500">{xClassCount}</span>
                  <span className="text-xs text-slate-400 ml-1">X-Class</span>
                </div>
              </div>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Window: {flaresData ? `${flaresData.query.startDate} → ${flaresData.query.endDate}` : '30d'}
              </p>
            </div>

            <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                NOAA Radio Blackout Scale &amp; Regions
              </p>
              <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#ECF4F6] tabular-nums">
                R{data?.currentFlux.rScaleCurrent ?? 0}
                <span className="text-xs text-slate-400 font-normal ml-1.5 capitalize">
                  {data?.currentFlux.rScaleText ?? 'none'}
                </span>
              </p>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Active Regions: {data?.activeRegions.length ?? 0} · F10.7:{' '}
                {data?.currentFlux.f107Flux ?? 'N/A'}
              </p>
            </div>
          </div>

          {/* Live Dual-Channel X-Ray Flux Chart */}
          <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
                  Live GOES-{displaySatellite ?? 18} X-Ray Flux Time-Series
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Source:{' '}
                  {fluxWindow === '24h' && xrayData
                    ? xrayData.source.attribution
                    : 'NOAA SWPC GOES-18 7-Day Feed'}{' '}
                  · Logarithmic irradiance (W/m²) with C1, M1, and X1 thresholds
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setFluxWindow('24h')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    fluxWindow === '24h'
                      ? 'bg-teal-500 text-[#041014] font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  24 Hours (1-Day Feed)
                </button>
                <button
                  type="button"
                  onClick={() => setFluxWindow('7d')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    fluxWindow === '7d'
                      ? 'bg-teal-500 text-[#041014] font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  7 Days
                </button>
              </div>
            </div>

            <div className="h-[320px] w-full">
              {chartSeries.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
                  No valid NOAA GOES X-ray measurements available in the current window.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartSeries} margin={{ top: 10, right: 20, left: 6, bottom: 5 }}>
                    <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" stroke="#64748B" tick={{ fontSize: 11 }} minTickGap={36} />
                    <YAxis
                      scale="log"
                      domain={[1e-8, 1e-3]}
                      allowDataOverflow
                      stroke="#64748B"
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v: number) => v.toExponential(0)}
                      width={60}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload;
                        return (
                          <div className="bg-[#05080B] border border-slate-700 rounded-lg p-3 text-xs font-mono space-y-1 shadow-xl text-slate-100">
                            <div className="text-slate-300">
                              {pt.timeTag.replace('T', ' ').slice(0, 19)} UTC
                            </div>
                            <div className="text-teal-300">
                              0.1–0.8 nm:{' '}
                              {pt.longFlux !== null
                                ? `${Number(pt.longFlux).toExponential(2)} W/m² (${pt.flareClass})`
                                : 'Missing'}
                            </div>
                            <div className="text-sky-500 dark:text-sky-400">
                              0.05–0.4 nm:{' '}
                              {pt.shortFlux !== null
                                ? `${Number(pt.shortFlux).toExponential(2)} W/m²`
                                : 'Missing'}
                            </div>
                            <div className="text-slate-400">
                              Hardness S/L: {pt.hardnessRatio !== null ? pt.hardnessRatio : 'N/A'}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine
                      y={1e-6}
                      stroke="#2DD4BF"
                      strokeDasharray="4 4"
                      strokeOpacity={0.45}
                      label={{ value: 'C1', position: 'insideTopRight', fill: '#2DD4BF', fontSize: 10 }}
                    />
                    <ReferenceLine
                      y={1e-5}
                      stroke="#14B8A6"
                      strokeDasharray="4 4"
                      strokeOpacity={0.65}
                      label={{ value: 'M1', position: 'insideTopRight', fill: '#14B8A6', fontSize: 10 }}
                    />
                    <ReferenceLine
                      y={1e-4}
                      stroke="#F43F5E"
                      strokeDasharray="4 4"
                      strokeOpacity={0.65}
                      label={{ value: 'X1', position: 'insideTopRight', fill: '#F43F5E', fontSize: 10 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="longFlux"
                      name="0.1–0.8 nm (Long)"
                      stroke="#14B8A6"
                      strokeWidth={1.8}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="shortFlux"
                      name="0.05–0.4 nm (Short)"
                      stroke="#38BDF8"
                      strokeWidth={1.2}
                      strokeOpacity={0.8}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Solar Flare Events (NASA DONKI + NOAA Attribution) & Active Regions Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
                      Solar Flare Event History
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {flaresData?.status === 'live'
                        ? `NASA DONKI FLR (${flaresData.events.length} events)`
                        : flaresData?.error || 'NOAA GOES & Edited XRA verified flare log'}
                    </p>
                  </div>

                  {flareDateRange && onChangeFlareDateRange && (
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <Calendar className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <input
                        type="date"
                        aria-label="Flare start date"
                        value={flareDateRange.startDate}
                        max={flareDateRange.endDate}
                        onChange={(e) =>
                          onChangeFlareDateRange({
                            ...flareDateRange,
                            startDate: e.target.value,
                          })
                        }
                        className="px-2 py-1 rounded bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800"
                      />
                      <span className="text-slate-400">→</span>
                      <input
                        type="date"
                        aria-label="Flare end date"
                        value={flareDateRange.endDate}
                        min={flareDateRange.startDate}
                        onChange={(e) =>
                          onChangeFlareDateRange({
                            ...flareDateRange,
                            endDate: e.target.value,
                          })
                        }
                        className="px-2 py-1 rounded bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter class, location, region..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#060A0D] border border-slate-300 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 w-48"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-md">
                    {(['ALL', 'C+', 'M+', 'X'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setFlareFilter(tab)}
                        className={`px-2.5 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                          flareFilter === tab
                            ? 'bg-teal-500 text-[#041014] font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[340px] overflow-y-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Peak / Begin UTC</th>
                      <th className="py-2.5 px-3 font-medium">Class</th>
                      <th className="py-2.5 px-3 font-medium">Location</th>
                      <th className="py-2.5 px-3 font-medium text-right">Region</th>
                      <th className="py-2.5 px-3 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                    {flaresLoading ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400 font-sans">
                          Querying solar flare event records...
                        </td>
                      </tr>
                    ) : filteredFlares.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400 font-sans">
                          No solar flare events recorded for the selected date range and class filter.
                        </td>
                      </tr>
                    ) : (
                      filteredFlares.map((fl) => (
                        <tr
                          key={fl.id}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors ${
                            fl.classLetter === 'M' || fl.classLetter === 'X'
                              ? 'bg-teal-500/5'
                              : ''
                          }`}
                        >
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {formatShortUtc(fl.peakTime || fl.beginTime, true)}
                          </td>
                          <td className={`py-2 px-3 whitespace-nowrap ${flareClassTone(fl.classLetter)}`}>
                            {fl.classType}
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {fl.sourceLocation || '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {fl.activeRegionNum ? `AR ${fl.activeRegionNum}` : '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400 font-sans whitespace-nowrap">
                            {fl.source}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#ECF4F6]">
                  Active Solar Regions
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Current NOAA magnetic classifications &amp; region flare counts
                </p>
              </div>

              <div className="overflow-x-auto max-h-[340px] overflow-y-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Region</th>
                      <th className="py-2.5 px-3 font-medium">Loc</th>
                      <th className="py-2.5 px-3 font-medium">Mag</th>
                      <th className="py-2.5 px-3 font-medium text-right">Area</th>
                      <th className="py-2.5 px-3 font-medium text-right">C / M / X</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                    {(data?.activeRegions ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400 font-sans">
                          No numbered active solar regions reported today.
                        </td>
                      </tr>
                    ) : (
                      (data?.activeRegions ?? []).map((reg) => (
                        <tr key={reg.region} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                          <td className="py-2 px-3 text-slate-900 dark:text-slate-100 font-semibold whitespace-nowrap">
                            AR {reg.region}
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {reg.location}
                          </td>
                          <td
                            className={`py-2 px-3 whitespace-nowrap ${
                              /G|D/i.test(reg.magClass)
                                ? 'text-teal-700 dark:text-teal-400 font-semibold'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {reg.magClass}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {reg.area}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {reg.cFlares} / {reg.mFlares} / {reg.xFlares}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
