import { AlertTriangle, Compass, Info, Orbit, RefreshCw, Satellite, ShieldAlert } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SpaceWeatherEnvironmentResponse } from '../types/solar';

interface SatelliteRiskSectionProps {
  spaceWeather: SpaceWeatherEnvironmentResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function SatelliteRiskSection({
  spaceWeather,
  loading,
  onRefresh,
}: SatelliteRiskSectionProps) {
  const cur = spaceWeather?.current;

  const magChartData = (spaceWeather?.magnetometerSeries ?? []).slice(-72).map((m) => ({
    time: m.timestamp.slice(11, 16),
    hp: m.hpNt !== null ? Number(m.hpNt.toFixed(1)) : null,
    total: m.totalNt !== null ? Number(m.totalNt.toFixed(1)) : null,
  }));

  const windChartData = (spaceWeather?.solarWindSeries ?? []).slice(-72).map((w) => ({
    time: w.timestamp.slice(11, 16),
    speed: w.protonSpeedKms !== null ? Math.round(w.protonSpeedKms) : null,
    bz: w.imfBzGsmNt !== null ? Number(w.imfBzGsmNt.toFixed(1)) : null,
  }));

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1 max-w-3xl">
          <p className="text-xs font-mono uppercase tracking-wider text-sky-500 dark:text-sky-400">
            Orbital Space Environment &amp; Spacecraft Risk Telemetry
          </p>
          <h2 className="font-display text-2xl font-semibold">
            Satellite Risk Intelligence
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Contextual radiation belt, magnetopause compression, planetary Kp drag heating, and L1
            solar wind shock telemetry from NOAA SWPC &amp; NASA DONKI.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1318] text-xs font-semibold hover:border-sky-400 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Orbital Telemetry
        </button>
      </div>

      {/* Explicit Operational Scope Disclaimer */}
      <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/70 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-teal-600 dark:text-teal-400" />
        <div>
          <strong className="font-semibold">Scope Disclaimer: </strong>
          {spaceWeather?.satelliteContext.disclaimer ??
            'Contextual space-weather indicators only. This platform does NOT perform NORAD/TLE conjunction screening or individual satellite collision predictions.'}
        </div>
      </div>

      {/* Top Spacecraft Environment KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            GOES Protons (&ge;10 / &ge;100 MeV)
          </div>
          <div className="font-mono text-2xl font-bold text-teal-600 dark:text-teal-400 tabular-nums">
            {cur?.proton10MeV !== null && cur?.proton10MeV !== undefined
              ? `${cur.proton10MeV.toFixed(2)} pfu`
              : 'N/A'}
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            NOAA S{cur?.sScaleCurrent ?? 0} · &ge;100 MeV:{' '}
            {cur?.proton100MeV !== null && cur?.proton100MeV !== undefined
              ? `${cur.proton100MeV.toFixed(3)} pfu`
              : 'N/A'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            GOES Magnetometer (Hp / Total)
          </div>
          <div className="font-mono text-2xl font-bold text-sky-500 dark:text-sky-400 tabular-nums">
            {cur?.goesMagHpNt !== null && cur?.goesMagHpNt !== undefined
              ? `${cur.goesMagHpNt.toFixed(1)} nT`
              : 'N/A'}
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Total Field:{' '}
            {cur?.goesMagTotalNt !== null && cur?.goesMagTotalNt !== undefined
              ? `${cur.goesMagTotalNt.toFixed(1)} nT`
              : 'N/A'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Planetary Kp &amp; NOAA G-Scale
          </div>
          <div className="font-mono text-2xl font-bold text-teal-300 tabular-nums">
            {cur?.kpIndex !== null && cur?.kpIndex !== undefined
              ? `Kp ${cur.kpIndex.toFixed(2)}`
              : 'N/A'}
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Scale: NOAA G{cur?.gScaleCurrent ?? 0} ({cur?.gScaleText ?? 'none'})
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            L1 Solar Wind &amp; IMF Bz
          </div>
          <div className="font-mono text-2xl font-bold tabular-nums">
            {cur?.protonSpeedKms !== null && cur?.protonSpeedKms !== undefined
              ? `${Math.round(cur.protonSpeedKms)} km/s`
              : 'N/A'}
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            IMF Bt {cur?.imfBtNt !== null && cur?.imfBtNt !== undefined ? `${cur.imfBtNt.toFixed(1)} nT` : 'N/A'} ·
            Bz {cur?.imfBzGsmNt !== null && cur?.imfBzGsmNt !== undefined ? `${cur.imfBzGsmNt.toFixed(1)} nT` : 'N/A'}
          </div>
        </div>
      </div>

      {/* Contextual Orbital Regime Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {(spaceWeather?.satelliteContext.items ?? []).map((item) => (
          <div
            key={item.id}
            className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Orbit className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0" />
                <div>
                  <div className="text-[11px] font-mono text-slate-400">{item.orbitScope}</div>
                  <h3 className="font-display text-base font-semibold">{item.regime}</h3>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-xs font-mono border shrink-0 ${
                  item.riskTier === 'Severe'
                    ? 'bg-rose-500/15 text-rose-500 border-rose-500/35'
                    : item.riskTier === 'High'
                      ? 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/35'
                      : item.riskTier === 'Moderate'
                        ? 'bg-teal-400/15 text-teal-300 border-teal-400/35'
                        : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                }`}
              >
                {item.riskTier}
              </span>
            </div>

            <div className="font-mono text-xs text-teal-300 bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
              {item.metricSummary}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {item.explanation}
            </p>
            <div className="text-[11px] font-mono text-slate-400">
              Latest timestamp:{' '}
              {item.sourceTimestamp ? item.sourceTimestamp.slice(0, 16).replace('T', ' ') + ' UTC' : 'N/A'}
            </div>
          </div>
        ))}
      </div>

      {/* Telemetry Charts: GOES Magnetometer & L1 Solar Wind */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              GOES Primary Magnetometer (Hp &amp; Total Field, nT)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compression of dayside GEO field (Hp dropping near 0 nT warns of magnetopause crossing)
            </p>
          </div>
          <div className="h-[240px] w-full">
            {magChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
                GOES magnetometer series unavailable
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={magChartData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" stroke="#64748B" tick={{ fontSize: 10 }} minTickGap={22} />
                  <YAxis stroke="#64748B" tick={{ fontSize: 10 }} width={40} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#05080B',
                      border: '1px solid #334155',
                      fontSize: '11px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <ReferenceLine y={0} stroke="#F43F5E" strokeDasharray="4 4" strokeOpacity={0.6} />
                  <Line type="monotone" dataKey="hp" name="Hp (nT)" stroke="#38BDF8" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="total" name="Total Field (nT)" stroke="#2DD4BF" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              L1 Upstream Solar Wind Speed (km/s) &amp; IMF Bz (nT)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              High-speed streams (&gt;550 km/s) paired with negative IMF Bz drive geomagnetic storms
            </p>
          </div>
          <div className="h-[240px] w-full">
            {windChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
                RTSW L1 wind/IMF series unavailable
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={windChartData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#334155" strokeOpacity={0.25} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" stroke="#64748B" tick={{ fontSize: 10 }} minTickGap={22} />
                  <YAxis yAxisId="left" stroke="#14B8A6" tick={{ fontSize: 10 }} width={40} />
                  <YAxis yAxisId="right" orientation="right" stroke="#38BDF8" tick={{ fontSize: 10 }} width={36} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#05080B',
                      border: '1px solid #334155',
                      fontSize: '11px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line yAxisId="left" type="monotone" dataKey="speed" name="Wind (km/s)" stroke="#14B8A6" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line yAxisId="right" type="monotone" dataKey="bz" name="IMF Bz (nT)" stroke="#38BDF8" strokeWidth={1.8} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* NASA DONKI Recent CME Catalog (honest availability reporting) */}
      <div className="bg-white dark:bg-[#0D1318] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold flex items-center gap-2">
              <Satellite className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Recent NASA DONKI Coronal Mass Ejections (14-Day Window)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {spaceWeather?.sources.nasaCme.detail ?? 'Checking NASA CCMC DONKI CME catalog...'}
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-100 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800">
            Status: {spaceWeather?.sources.nasaCme.status ?? '—'}
          </span>
        </div>

        {(spaceWeather?.recentCmes ?? []).length === 0 ? (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#060A0D] border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <Info className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0" />
            <span>
              {spaceWeather?.sources.nasaCme.status === 'unavailable'
                ? spaceWeather.sources.nasaCme.detail
                : 'No CME events reported in NASA DONKI over the past 14 days.'}
            </span>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#060A0D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Start UTC</th>
                  <th className="py-2.5 px-3">Location / AR</th>
                  <th className="py-2.5 px-3 text-right">Speed</th>
                  <th className="py-2.5 px-3 text-right">Half-Angle</th>
                  <th className="py-2.5 px-3">Catalog Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {spaceWeather!.recentCmes.map((cme) => (
                  <tr key={cme.activityId}>
                    <td className="py-2.5 px-3">{cme.startTime.slice(0, 16).replace('T', ' ')}</td>
                    <td className="py-2.5 px-3">
                      {cme.sourceLocation || 'N/A'}
                      {cme.activeRegionNum ? ` · AR ${cme.activeRegionNum}` : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right text-teal-600 dark:text-teal-400">
                      {cme.speedKms !== null ? `${cme.speedKms} km/s` : 'N/A'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {cme.halfAngleDeg !== null ? `${cme.halfAngleDeg}°` : 'N/A'}
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-500 dark:text-slate-400 max-w-md truncate">
                      {cme.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
