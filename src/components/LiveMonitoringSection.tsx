import { useMemo, useState } from 'react';
import {
  AlertCircle,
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
import type { SolarTelemetryResponse } from '../types/solar';

interface LiveMonitoringSectionProps {
  data: SolarTelemetryResponse | null;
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
  if (letter === 'M') return 'text-[#FF7518] font-semibold';
  if (letter === 'C') return 'text-amber-600 dark:text-[#FFC857]';
  return 'text-slate-600 dark:text-slate-300';
}

export function LiveMonitoringSection({
  data,
  loading,
  refreshing,
  error,
  autoRefreshSec,
  onChangeAutoRefresh,
  onManualRefresh,
}: LiveMonitoringSectionProps) {
  const [fluxWindow, setFluxWindow] = useState<'24h' | '7d'>('24h');
  const [flareFilter, setFlareFilter] = useState<'ALL' | 'C+' | 'M+'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const chartSeries = useMemo(() => {
    const raw = fluxWindow === '24h' ? data?.fluxSeries24h ?? [] : data?.fluxSeries7d ?? [];
    return raw.map((pt) => ({
      ...pt,
      label: formatShortUtc(pt.timeTag, fluxWindow === '7d'),
    }));
  }, [data, fluxWindow]);

  const filteredFlares = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.recentFlares ?? [])
      .filter((f) => {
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
          f.flareClass.toLowerCase().includes(q) ||
          f.source.toLowerCase().includes(q) ||
          (f.region ? String(f.region).includes(q) : false) ||
          f.location.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [data, flareFilter, searchQuery]);

  const sourcesList = data
    ? [
        data.sources.noaaFlux,
        data.sources.noaaFlares,
        data.sources.noaaRegions,
        data.sources.nasaDonki,
      ]
    : [];

  return (
    <section id="live-monitoring" className="max-w-[1320px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header + Freshness & Refresh Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-200 dark:border-slate-800/80 pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-[#FF7518]">
            Live Space Weather Telemetry
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-[#F5F7FF] tracking-tight">
            NOAA GOES X-Ray Flux &amp; Flare Monitoring
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Direct 1-minute dual-band X-ray flux from GOES-{data?.currentFlux.satellite ?? 18},
            combined with 31-day NOAA flare records and active solar magnetic region telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-700 dark:text-slate-300 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
            <Clock className="w-3.5 h-3.5 text-[#FF7518] shrink-0" />
            <span className="whitespace-nowrap">
              {data ? `UTC ${formatShortUtc(data.fetchedAt, true)}` : 'Syncing...'}
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800 rounded-lg">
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
                    ? 'bg-[#FF7518] text-[#03040A] font-semibold'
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
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-[#0B1026] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:border-[#FF7518] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing' : 'Refresh Now'}
          </button>
        </div>
      </div>

      {/* Error & Stale Data States */}
      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/70 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <WifiOff className="w-5 h-5 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                Upstream Telemetry Connection Issue
              </p>
              <p className="text-xs text-rose-700 dark:text-rose-300/90">{error}</p>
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

      {data?.isStale && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-lg p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 text-[#FF7518] shrink-0" />
            <span>
              Serving cached telemetry ({data.cacheAgeSeconds}s old) while upstream NOAA endpoint
              recovers.
            </span>
          </div>
          <button
            type="button"
            onClick={onManualRefresh}
            className="text-xs font-semibold text-[#FF7518] underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry Now
          </button>
        </div>
      )}

      {/* Upstream Data Provenance Status Grid */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {sourcesList.map((src) => {
            const isLive = src.status === 'live';
            const isCached = src.status === 'cached';
            return (
              <div
                key={src.name}
                className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-3.5 space-y-1"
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
                          ? 'text-amber-600 dark:text-[#FFC857]'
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

      {loading && !data ? (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-slate-200 dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 rounded-lg" />
            ))}
          </div>
          <div className="h-80 bg-slate-200 dark:bg-[#0B1026] border border-slate-300 dark:border-slate-800 rounded-lg" />
        </div>
      ) : (
        data && (
          <>
            {/* 4-Column Live Observation Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">0.1–0.8 nm X-Ray Flux</p>
                <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                  {data.currentFlux.longFluxWm2.toExponential(2)}
                  <span className="text-xs text-slate-400 font-normal ml-1.5">W/m²</span>
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Class <span className="text-[#FF7518] dark:text-[#FFC857] font-semibold">{data.currentFlux.flareClass}</span> · GOES-{data.currentFlux.satellite}
                </p>
              </div>

              <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Hardness Ratio &amp; F10.7 Radio</p>
                <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                  {data.currentFlux.hardnessRatio.toFixed(4)}
                  <span className="text-xs text-slate-400 font-normal ml-1.5">S/L</span>
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  F10.7cm:{' '}
                  <span className="text-sky-600 dark:text-[#37BFFF]">
                    {data.currentFlux.f107Flux !== null ? `${data.currentFlux.f107Flux} sfu` : '—'}
                  </span>
                </p>
              </div>

              <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Active Sunspot Regions</p>
                <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                  {data.activeRegions.length}
                  <span className="text-xs text-slate-400 font-normal ml-1.5">regions</span>
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Complex (βγ/δ):{' '}
                  <span className="text-[#FF7518] dark:text-[#FFC857]">
                    {data.activeRegions.filter((r) => /G|D/i.test(r.magClass)).length}
                  </span>
                </p>
              </div>

              <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-1.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Official NOAA R-Scale (Radio)</p>
                <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-[#F5F7FF] tabular-nums">
                  R{data.currentFlux.rScaleCurrent}
                  <span className="text-xs text-slate-400 font-normal ml-1.5 capitalize">
                    {data.currentFlux.rScaleText}
                  </span>
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  NOAA 24h R1–R2:{' '}
                  <span className="text-slate-800 dark:text-slate-200">
                    {data.currentFlux.noaaMinorProb24h !== null
                      ? `${data.currentFlux.noaaMinorProb24h}%`
                      : '—'}
                  </span>{' '}
                  · R3+: {data.currentFlux.noaaMajorProb24h !== null ? `${data.currentFlux.noaaMajorProb24h}%` : '—'}
                </p>
              </div>
            </div>

            {/* Live Dual-Channel X-Ray Flux Chart */}
            <div className="bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
                    Live GOES-{data.currentFlux.satellite} X-Ray Flux Telemetry
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Logarithmic irradiance (W/m²) with C1 (10⁻⁶), M1 (10⁻⁵), and X1 (10⁻⁴) thresholds
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-lg self-start">
                  <button
                    type="button"
                    onClick={() => setFluxWindow('24h')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      fluxWindow === '24h'
                        ? 'bg-[#FF7518] text-[#03040A] font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    24 Hours
                  </button>
                  <button
                    type="button"
                    onClick={() => setFluxWindow('7d')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      fluxWindow === '7d'
                        ? 'bg-[#FF7518] text-[#03040A] font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    7 Days
                  </button>
                </div>
              </div>

              <div className="h-[320px] w-full">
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
                          <div className="bg-[#03040A] border border-slate-700 rounded-lg p-3 text-xs font-mono space-y-1 shadow-xl text-slate-100">
                            <div className="text-slate-300">{pt.timeTag.replace('T', ' ').slice(0, 19)} UTC</div>
                            <div className="text-[#FFC857]">
                              0.1–0.8 nm: {Number(pt.longFlux).toExponential(2)} W/m² ({pt.flareClass})
                            </div>
                            <div className="text-[#37BFFF]">
                              0.05–0.4 nm: {Number(pt.shortFlux).toExponential(2)} W/m²
                            </div>
                            <div className="text-slate-400">Hardness S/L: {pt.hardnessRatio}</div>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine
                      y={1e-6}
                      stroke="#FFC857"
                      strokeDasharray="4 4"
                      strokeOpacity={0.45}
                      label={{ value: 'C1', position: 'insideTopRight', fill: '#FFC857', fontSize: 10 }}
                    />
                    <ReferenceLine
                      y={1e-5}
                      stroke="#FF7518"
                      strokeDasharray="4 4"
                      strokeOpacity={0.65}
                      label={{ value: 'M1', position: 'insideTopRight', fill: '#FF7518', fontSize: 10 }}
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
                      stroke="#FF7518"
                      strokeWidth={1.8}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="shortFlux"
                      name="0.05–0.4 nm (Short)"
                      stroke="#37BFFF"
                      strokeWidth={1.2}
                      strokeOpacity={0.8}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Flare Catalog & Active Regions Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
                      Recent Solar Flare Catalog
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Deduplicated 31-day NOAA GOES &amp; Edited XRA events ({data.recentFlares.length} total)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter class or region..."
                        className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#050816] border border-slate-300 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-[#FF7518] w-40"
                      />
                    </div>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-[#050816] border border-slate-200 dark:border-slate-800 rounded-md">
                      {(['ALL', 'C+', 'M+'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setFlareFilter(tab)}
                          className={`px-2.5 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                            flareFilter === tab
                              ? 'bg-[#FF7518] text-[#03040A] font-semibold'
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
                    <thead className="sticky top-0 bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Peak UTC</th>
                        <th className="py-2.5 px-3 font-medium">Class</th>
                        <th className="py-2.5 px-3 font-medium text-right">Peak Flux</th>
                        <th className="py-2.5 px-3 font-medium text-right">Region</th>
                        <th className="py-2.5 px-3 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                      {filteredFlares.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400 font-sans">
                            No flare events match the selected class filter.
                          </td>
                        </tr>
                      ) : (
                        filteredFlares.map((fl) => (
                          <tr key={fl.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                            <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatShortUtc(fl.maxTime, true)}
                            </td>
                            <td className={`py-2 px-3 whitespace-nowrap ${flareClassTone(fl.classLetter)}`}>
                              {fl.flareClass}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {fl.peakFluxWm2.toExponential(2)}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {fl.region ? `AR ${fl.region}` : '—'}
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

              <div className="lg:col-span-5 bg-white dark:bg-[#0B1026] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F5F7FF]">
                    Active Solar Regions
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Current NOAA magnetic classifications &amp; region flare counts
                  </p>
                </div>

                <div className="overflow-x-auto max-h-[340px] overflow-y-auto border border-slate-200 dark:border-slate-800/70 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-[#050816] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Region</th>
                        <th className="py-2.5 px-3 font-medium">Loc</th>
                        <th className="py-2.5 px-3 font-medium">Mag</th>
                        <th className="py-2.5 px-3 font-medium text-right">Area</th>
                        <th className="py-2.5 px-3 font-medium text-right">C / M / X</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono tabular-nums">
                      {data.activeRegions.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400 font-sans">
                            No numbered active solar regions reported today.
                          </td>
                        </tr>
                      ) : (
                        data.activeRegions.map((reg) => (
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
                                  ? 'text-[#FF7518] dark:text-[#FFC857] font-semibold'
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
        )
      )}
    </section>
  );
}
